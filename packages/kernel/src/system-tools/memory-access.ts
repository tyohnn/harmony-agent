import {
    CHANNEL_INDEX_TOKENS,
    MEMORY_INDEX,
    MEMORY_INDEX_BYTES,
    MEMORY_INDEX_LINES,
    MEMORY_ROOT,
    memoryFileIssue,
    memoryPlaces,
    resolveMemoryPath,
    roughTokens,
    toolPathOf,
    type MemoryPlace,
} from "@os-playground/agents";
import { Schema } from "effect";

import { rangeOfSession } from "../access";
import type { KernelConfig } from "../config";
import { readDriveFile, writeDriveFile, type DriveCaller, type DriveWrite } from "../drive";
import type { ToolCaller, ToolOutcome } from "./registry";

/**
 * 메모리 도구 묶음(`./memory`)이 함께 쓰는 거절 글과 판정: 경로를 그 세션의 자리로 옮기기 · 내용의 frontmatter 와 크기 · 쓴 결과의 답 · 고쳐 쓰기.
 */
export const memoryPath = Schema.String.check(Schema.isMinLength(1)).annotate({
    description: "메모리의 경로. /memories/project/… · /memories/agent/… 가운데 이 세션에 있는 자리다. /memories 를 보면 자리의 목록이 나온다",
});

export const fileText = Schema.String.annotate({ description: "파일의 내용 전체. MEMORY.md 가 아니면 맨 앞에 frontmatter(---, name: …, description: …, ---)를 단다" });

export const NO_PLACE = "이 세션에 없는 메모리 자리예요. 이 세션의 자리를 먼저 살펴 주세요. (memory_view /memories)";
/**
 * 에이전트 공간이 없는 에이전트(하모니)의 세션이 `/memories/agent` 를 가리켰다(2026-11-19). 하모니는 운영의 에이전트라 조직마다의 기억이 없고 프로젝트의 메모리만 쓴다.
 * 이 세션에 없는 자리지만 모델이 다른 자리를 찾아 헤매지 않게 따로 알린다.
 */
export const NO_AGENT_PLACE = "이 에이전트에게는 에이전트 메모리가 없어요. 프로젝트의 메모리를 써 주세요. (/memories/project)";
export const NO_FILE = "그 메모리 파일을 찾지 못했어요. 그 자리의 파일을 먼저 살펴 주세요. (memory_view)";
const NOT_FILE = "메모리 파일은 마크다운 파일이어야 해요. (.md, 예: /memories/project/tone.md)";
export const INVALID_PATH = "쓸 수 없는 경로예요. 자리 안의 파일 경로로 적어 주세요. (/memories/<자리>/<파일>.md, .. 는 쓰지 않아요)";
export const NO_FRONTMATTER = "핵심 메모리가 아닌 파일은 맨 앞에 이름과 설명을 달아 주세요. (frontmatter: ---, name: 짧은 이름, description: 언제 읽을지 한 줄, ---)";
export const TOO_LARGE = "메모리 파일이 너무 커요. 여러 파일로 나눠 주세요. (파일 하나에 100KB까지)";
export const NOT_COORDINATOR = "프로젝트의 핵심 메모리는 그 프로젝트의 코디네이터만 고쳐요. 이 자리의 다른 메모리 파일에 쓰거나 코디네이터에게 전해 주세요. (MEMORY.md, mcp__os__coordinator_send)";
const WIDER_MEMORY = "이 메모리는 지금 세션보다 보는 사람이 많아서 여기서는 쓸 수 없어요. 이 세션의 자리에 써 주세요. (/memories/project)";
/**
 * 에이전트 메모리는 세션에서 쓰지 않는다(보안 리뷰 2026-11-06, 사람의 결정). 공개 채널의 누구나 시켜서 쓴 것이 다른 사람의 DM 턴에 실려 지시를
 * 심는 통로가 되기 때문이다. 어디서나 쓸 일솜씨는 백그라운드 정리기가 세션에서 선택해 적고, 조직 소유자는 드라이브 화면에서 고친다.
 */
export const AGENT_MEMORY_READONLY = "에이전트 메모리는 세션에서 고칠 수 없어요. 프로젝트의 메모리에 적어 주세요. (/memories/agent 는 읽기 전용, /memories/project)";
const DENIED = "이 메모리 자리에는 쓸 수 없어요. 읽기만 할 수 있는 자리예요.";
const UNAVAILABLE = "드라이브에 연결하지 못해 메모리를 쓰지 못했어요. 쓴 것은 없으니 잠시 뒤 다시 써 주세요.";
const CONFLICT = "그사이 누군가 이 메모리를 고쳤어요. 지금 내용을 읽고 다시 고쳐 주세요. (memory_view)";
export const EXISTS = "옮길 자리에 이미 파일이 있어요. 다른 경로를 선택하거나 그 파일을 먼저 삭제해 주세요.";
export const FOLDER = "폴더는 삭제하지 않아요. 파일을 하나씩 삭제해 주세요.";

const indexTooLong = (place: MemoryPlace, content: string): string | undefined =>
{
    if (place.kind === "project")
    {
        const tokens = roughTokens(content);

        return tokens > CHANNEL_INDEX_TOKENS
            ? `핵심 메모리가 너무 길어요. 줄이고, 자세한 것은 다른 메모리 파일로 옮겨 가리켜 주세요. (MEMORY.md, 어림 ${CHANNEL_INDEX_TOKENS.toLocaleString("en-US")} 토큰까지, 지금 ${tokens.toLocaleString("en-US")})`
            : undefined;
    }

    return content.split("\n").length > MEMORY_INDEX_LINES || new TextEncoder().encode(content).length > MEMORY_INDEX_BYTES
        ? `핵심 메모리가 너무 길어서 세션에 다 실리지 않아요. 줄이고, 자세한 것은 다른 메모리 파일로 옮겨 가리켜 주세요. (MEMORY.md, ${MEMORY_INDEX_LINES}줄 · ${MEMORY_INDEX_BYTES.toLocaleString("en-US")}바이트까지)`
        : undefined;
};

export const ok = (data: Readonly<Record<string, unknown>>): ToolOutcome => ({ ok: true, data });

export const fail = (message: string): ToolOutcome => ({ ok: false, message });

export const bySession = (caller: ToolCaller): DriveCaller => ({ type: "session_actor", sessionId: caller.sessionId });

/** 이 세션에 없는 자리를 가리켰을 때의 거절 글. 에이전트 자리가 없는 세션이 `/memories/agent` 를 가리켰으면 그렇다고 알린다 */
export const missingPlace = (places: ReadonlyArray<MemoryPlace>, raw: string): string =>
{
    const path = raw.trim();
    const agentRoot = `${MEMORY_ROOT}/agent`;

    return (path === agentRoot || path.startsWith(`${agentRoot}/`)) && !places.some((place) => place.kind === "agent") ? NO_AGENT_PLACE : NO_PLACE;
};

/** 그 세션의 자리. 세션이 없으면 자리도 없다 */
export const placesOf = async (caller: ToolCaller, config: KernelConfig): Promise<ReadonlyArray<MemoryPlace>> =>
{
    const range = await rangeOfSession(caller.sessionId, config);

    return range === undefined ? [] : memoryPlaces(range.audience, caller.instanceId, range.roster);
};

type Target = { readonly place: MemoryPlace; readonly path: string } | { readonly fail: string };

/**
 * 쓰는 도구의 파일 하나를 자리와 공간 안의 경로로. 파일이 아니거나 이 세션에 없는 자리면 모델이 읽을 거절 글이다. 에이전트 메모리는 쓰는 도구가
 * 받지 않는다(`AGENT_MEMORY_READONLY`). 읽기(`memory.view`)는 이 함수를 지나지 않는다.
 */
export const fileTarget = async (raw: string, caller: ToolCaller, config: KernelConfig): Promise<Target> =>
{
    const places = await placesOf(caller, config);
    const resolved = resolveMemoryPath(places, raw);

    switch (resolved.kind)
    {
        case "file":
            return resolved.place.kind === "agent" ? { fail: AGENT_MEMORY_READONLY } : { place: resolved.place, path: resolved.path };
        case "missing":
            return { fail: missingPlace(places, raw) };
        case "invalid":
            return { fail: INVALID_PATH };
        case "root":
        case "folder":
            return { fail: NOT_FILE };
    }
};

/** 쓰기 전에 도구가 지키는 것: frontmatter · 크기 · MEMORY.md 의 상한 */
export const contentIssue = (place: MemoryPlace, path: string, content: string): string | undefined =>
{
    switch (memoryFileIssue(path, content))
    {
        case "frontmatter":
            return NO_FRONTMATTER;
        case "too_large":
            return TOO_LARGE;
        case undefined:
            return path === MEMORY_INDEX ? indexTooLong(place, content) : undefined;
    }
};

export const writtenOutcome = (written: DriveWrite | undefined, place: MemoryPlace, path: string): ToolOutcome =>
{
    switch (written?.kind)
    {
        case undefined:
            return fail(NO_PLACE);
        case "written":
            return ok({ path: toolPathOf(place, path), version: written.version.version, operation: written.version.operation });
        case "unchanged":
            return ok({ path: toolPathOf(place, path), unchanged: true });
        case "denied":
            return fail(written.index === true ? NOT_COORDINATOR : written.wider === true ? WIDER_MEMORY : DENIED);
        case "conflict":
            return fail(CONFLICT);
        case "unavailable":
            return fail(UNAVAILABLE);
        case "invalid":
            return fail(TOO_LARGE);
    }
};

/** 고칠 내용을 정해 쓴다. 지금 파일을 읽어 `edit` 에 넘기고, 돌려준 글이 맞으면 읽은 버전을 기준 버전으로 쓴다 */
export const rewrite = async (raw: string, caller: ToolCaller, config: KernelConfig, edit: (current: string) => string | { readonly fail: string }): Promise<ToolOutcome> =>
{
    const target = await fileTarget(raw, caller, config);

    if ("fail" in target)
    {
        return fail(target.fail);
    }

    const current = await readDriveFile(target.place.space, target.path, bySession(caller), config);

    if (current === undefined || current.content === null)
    {
        return fail(NO_FILE);
    }

    const next = edit(current.content);

    if (typeof next !== "string")
    {
        return fail(next.fail);
    }

    const issue = contentIssue(target.place, target.path, next);

    return issue !== undefined
        ? fail(issue)
        : writtenOutcome(await writeDriveFile(target.place.space, { path: target.path, content: next, baseVersion: current.version }, bySession(caller), config), target.place, target.path);
};
