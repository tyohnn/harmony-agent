import {
    CHANNEL_INDEX_TOKENS,
    isMemoryFile,
    isMemoryPath,
    MEMORY_INDEX,
    MEMORY_INDEX_BYTES,
    MEMORY_INDEX_LINES,
    memoryFileIssue,
    memoryPlaces,
    resolveMemoryPath,
    roughTokens,
    searchMemory,
    toolPathOf,
    touchedMeta,
    type MemoryPlace,
    type SearchDocument,
} from "@os-playground/agents";
import { Schema } from "effect";

import { rangeOfSession } from "../access";
import type { KernelConfig } from "../config";
import { listSpace, readDriveFile, spaceToWiden, writeDriveFile, type DriveCaller, type DriveWrite } from "../drive";
import { defineTool, type SystemTool, type ToolCaller, type ToolOutcome, type WideningAsk } from "./registry";
import { loggedAs } from "../failure";

/**
 * 메모리 도구 묶음(2026-11-06, 사람의 결정). 메모리는 드라이브 공간의 `memory/` 폴더이고, 에이전트는 이 묶음으로만 메모리를 읽고 고친다
 * (`docs/decisions/2026-11-06-메모리는-공간의-memory-폴더이고-세션은-프로젝트-팀-에이전트의-MEMORY-md-를-받는다.md`).
 *
 * ⚠ **모양은 Anthropic API 의 memory tool(`memory_20250818`)의 명령을 따른다.** view · create · str_replace · insert · delete · rename 이고 칸 이름도
 *    같다(`path` · `view_range` · `file_text` · `old_str` · `new_str` · `insert_line` · `insert_text` · `old_path` · `new_path`). 모델이 익숙한 모양이라서다.
 *    다만 명령 하나가 도구 하나다. 묻지 않는 것을 view 하나로 두려면 도구가 갈라져야 한다.
 * ⚠ **경로는 자리로 부른다**(`/memories/project` · `/memories/team/<팀 슬러그>` · `/memories/agent` · `/memories/dm`). 도메인의 `memoryPlaces` 가 그 세션의
 *    청중으로 자리를 고르고, `resolveMemoryPath` 가 그 자리의 공간 안 `memory/…` 로 옮긴다. 이 세션에 없는 자리는 없는 것으로 답한다.
 * ⚠ **판정은 드라이브 API 그대로다.** 세션의 자격으로 부르므로 청중 판정 · DM 에서 묻기(`widens` → `spaceToWiden`) · 비공개 채널에서 에이전트 메모리를
 *    거절하는 일이 드라이브의 문 하나에서 일어난다. 이 파일이 더 지키는 것은 셋이다: MEMORY.md 밖의 파일은 frontmatter 의 name · description 이 있어야
 *    하고(`memoryFileIssue`), 팀 · 프로젝트의 MEMORY.md 는 그 채널의 코디네이터만 고치며(드라이브 API 도 막는다), 크기의 상한이다.
 * ⚠ 쓰기는 모두 읽은 판을 기준 판으로 준다. 그 사이 사람이 드라이브 화면에서 고쳤으면 덮지 않는다.
 */
const memoryPath = Schema.String.check(Schema.isMinLength(1)).annotate({
    description: "메모리의 경로. /memories/project/… · /memories/team/<팀 슬러그>/… · /memories/agent/… · /memories/dm/… 가운데 이 대화에 있는 자리다. /memories 를 보면 자리의 목록이 나온다",
});

const fileText = Schema.String.annotate({ description: "파일의 내용 전체. MEMORY.md 가 아니면 맨 앞에 frontmatter(---, name: …, description: …, ---)를 단다" });

export const NO_PLACE = "이 대화에 없는 메모리 자리예요. 이 대화의 자리를 먼저 살펴 주세요. (memory_view /memories)";
export const NO_FILE = "그 메모리 파일을 찾지 못했어요. 그 자리의 파일을 먼저 살펴 주세요. (memory_view)";
export const NOT_FILE = "메모리 파일은 마크다운 파일이어야 해요. (.md, 예: /memories/project/tone.md)";
export const INVALID_PATH = "쓸 수 없는 경로예요. 자리 안의 파일 경로로 적어 주세요. (/memories/<자리>/<파일>.md, .. 는 쓰지 않아요)";
export const NO_FRONTMATTER = "핵심 메모리가 아닌 파일은 맨 앞에 이름과 설명을 달아 주세요. (frontmatter: ---, name: 짧은 이름, description: 언제 읽을지 한 줄, ---)";
export const TOO_LARGE = "메모리 파일이 너무 커요. 여러 파일로 나눠 주세요. (파일 하나에 100KB까지)";
export const NOT_COORDINATOR = "팀 · 프로젝트의 핵심 메모리는 그 채널의 코디네이터만 고쳐요. 이 자리의 다른 메모리 파일에 쓰거나 코디네이터에게 전해 주세요. (MEMORY.md, mcp__os__coordinator_send)";
export const WIDER_MEMORY = "이 메모리는 지금 대화보다 보는 사람이 많아서 여기서는 쓸 수 없어요. 이 대화의 자리에 써 주세요. (채널이면 그 채널, DM 이면 /memories/dm)";
/**
 * 에이전트 메모리는 대화에서 쓰지 않는다(보안 리뷰 2026-11-06, 사람의 결정). 공개 채널의 누구나 시켜서 쓴 것이 다른 사람의 DM 차례에 실려 지시를
 * 심는 통로가 되기 때문이다. 어디서나 쓸 일솜씨는 백그라운드 정리기가 대화에서 골라 적고, 조직 소유자는 드라이브 화면에서 고친다.
 */
export const AGENT_MEMORY_READONLY = "에이전트 메모리는 대화에서 고칠 수 없어요. 이 자리의 메모리(프로젝트 · 팀 · DM)에 적어 주세요. (/memories/agent 는 읽기 전용)";
const DENIED = "이 메모리 자리에는 쓸 수 없어요. 읽기만 할 수 있는 자리예요.";
const CONFLICT = "그사이 누군가 이 메모리를 고쳤어요. 지금 내용을 읽고 다시 고쳐 주세요. (memory_view)";
const EXISTS = "옮길 자리에 이미 파일이 있어요. 다른 경로를 고르거나 그 파일을 먼저 지워 주세요.";
const FOLDER = "폴더는 지우지 않아요. 파일을 하나씩 지워 주세요.";

const indexTooLong = (place: MemoryPlace, content: string): string | undefined =>
{
    if (place.kind === "team" || place.kind === "project")
    {
        const tokens = roughTokens(content);

        return tokens > CHANNEL_INDEX_TOKENS
            ? `핵심 메모리가 너무 길어요. 줄이고, 자세한 것은 다른 메모리 파일로 옮겨 가리켜 주세요. (MEMORY.md, 어림 ${CHANNEL_INDEX_TOKENS.toLocaleString("en-US")} 토큰까지, 지금 ${tokens.toLocaleString("en-US")})`
            : undefined;
    }

    return content.split("\n").length > MEMORY_INDEX_LINES || new TextEncoder().encode(content).length > MEMORY_INDEX_BYTES
        ? `핵심 메모리가 너무 길어서 대화에 다 실리지 않아요. 줄이고, 자세한 것은 다른 메모리 파일로 옮겨 가리켜 주세요. (MEMORY.md, ${MEMORY_INDEX_LINES}줄 · ${MEMORY_INDEX_BYTES.toLocaleString("en-US")}바이트까지)`
        : undefined;
};

const ok = (data: Readonly<Record<string, unknown>>): ToolOutcome => ({ ok: true, data });

const fail = (message: string): ToolOutcome => ({ ok: false, message });

const bySession = (caller: ToolCaller): DriveCaller => ({ type: "session_actor", sessionId: caller.sessionId, ...(caller.approved === true ? { approved: true } : {}) });

/** 그 세션의 자리. 세션이 없으면 자리도 없다 */
const placesOf = async (caller: ToolCaller, config: KernelConfig): Promise<ReadonlyArray<MemoryPlace>> =>
{
    const range = await rangeOfSession(caller.sessionId, config);

    return range === undefined ? [] : memoryPlaces(range.audience, range.roster, caller.instanceId);
};

type Target = { readonly place: MemoryPlace; readonly path: string } | { readonly fail: string };

/**
 * 쓰는 도구의 파일 하나를 자리와 공간 안의 경로로. 파일이 아니거나 이 대화에 없는 자리면 모델이 읽을 거절 글이다. 에이전트 메모리는 쓰는 도구가
 * 받지 않는다(`AGENT_MEMORY_READONLY`). 읽기(`memory.view`)는 이 함수를 지나지 않는다.
 */
const fileTarget = async (raw: string, caller: ToolCaller, config: KernelConfig): Promise<Target> =>
{
    const resolved = resolveMemoryPath(await placesOf(caller, config), raw);

    switch (resolved.kind)
    {
        case "file":
            return resolved.place.kind === "agent" ? { fail: AGENT_MEMORY_READONLY } : { place: resolved.place, path: resolved.path };
        case "missing":
            return { fail: NO_PLACE };
        case "invalid":
            return { fail: INVALID_PATH };
        case "root":
        case "folder":
            return { fail: NOT_FILE };
    }
};

/** 쓰기 전에 도구가 지키는 것: frontmatter · 크기 · MEMORY.md 의 상한 */
const contentIssue = (place: MemoryPlace, path: string, content: string): string | undefined =>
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

const writtenOutcome = (written: DriveWrite | undefined, place: MemoryPlace, path: string): ToolOutcome =>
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
        case "invalid":
            return fail(TOO_LARGE);
    }
};

/** 고칠 내용을 정해 쓴다. 지금 파일을 읽어 `edit` 에 넘기고, 돌려준 글이 맞으면 읽은 판을 기준 판으로 쓴다 */
const rewrite = async (raw: string, caller: ToolCaller, config: KernelConfig, edit: (current: string) => string | { readonly fail: string }): Promise<ToolOutcome> =>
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

/**
 * 쓰는 도구가 DM 을 연 사람에게 물어야 하는가. 드라이브의 `spaceToWiden` 그대로이고, 에이전트 메모리는 「조직 공개 기억」으로, 그 밖은 그 공간의 이름으로
 * 승인 카드를 세운다.
 */
const widensAt = async (raw: string, caller: ToolCaller, config: KernelConfig): Promise<WideningAsk | undefined> =>
{
    const target = await fileTarget(raw, caller, config);

    if ("fail" in target)
    {
        return undefined;
    }

    const name = await spaceToWiden(target.place.space, target.path, bySession(caller), config);
    const file = toolPathOf(target.place, target.path);

    if (name === undefined)
    {
        return undefined;
    }

    return { widening: { place: "space", name, file }, refusal: WIDER_MEMORY };
};

export const memoryView = defineTool({
    name: "memory.view",
    description: "메모리를 본다. /memories 를 주면 이 대화의 자리(경로 · 종류)를, 자리나 폴더를 주면 그 아래 메모리 파일(경로 · name · description · 바이트 수 · 고친 시각)을, 파일을 주면 내용과 판을 돌려준다. view_range [첫 줄, 끝 줄](1부터, 끝 줄 -1 은 끝까지)을 주면 그 줄만 준다.",
    input: Schema.Struct({
        path: memoryPath,
        view_range: Schema.optionalKey(Schema.Array(Schema.Int).annotate({ description: "[첫 줄, 끝 줄]. 1부터 세고, 끝 줄이 -1 이면 끝까지다" })),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const places = await placesOf(caller, config);
        const resolved = resolveMemoryPath(places, input.path);

        switch (resolved.kind)
        {
            case "root":
                return ok({ places: places.map((place) => ({ path: place.root, kind: place.kind })) });
            case "missing":
                return fail(NO_PLACE);
            case "invalid":
                return fail(INVALID_PATH);
            case "folder":
            {
                const entries = await listSpace(resolved.place.space, bySession(caller), config);
                const prefix = `${resolved.path}/`;

                return entries === undefined
                    ? ok({ path: toolPathOf(resolved.place, resolved.path), files: [] })
                    : ok({
                        path: toolPathOf(resolved.place, resolved.path),
                        files: entries
                            .filter((entry) => entry.shared === undefined && isMemoryPath(entry.path) && entry.path.startsWith(prefix))
                            .map((entry) => ({
                                path: toolPathOf(resolved.place, entry.path),
                                ...(entry.meta?.name === undefined ? {} : { name: entry.meta.name }),
                                ...(entry.meta?.description === undefined ? {} : { description: entry.meta.description }),
                                size: entry.size,
                                updatedAt: entry.updatedAt,
                            })),
                    });
            }
            case "file":
            {
                const file = await readDriveFile(resolved.place.space, resolved.path, bySession(caller), config);

                if (file === undefined || file.content === null)
                {
                    return fail(NO_FILE);
                }

                // ⚠ 실제로 연 것만 읽은 때를 올린다(2026-11-06). 목록에 실리거나 검색에 걸린 것으로는 오르지 않는다. 적지 못해도 읽기는 끝난 것이다
                if (isMemoryFile(resolved.path))
                {
                    await config.store.setDriveFileMeta(config.tenantId, file.spaceId, resolved.path, file.version, touchedMeta(file.meta, new Date().toISOString())).catch(loggedAs(`기억을 읽은 때를 적지 못했어요(${resolved.path})`, false));
                }

                const [first, last] = input.view_range ?? [];
                const lines = file.content.split("\n");
                const content = first === undefined ? file.content : lines.slice(Math.max(first, 1) - 1, last === undefined || last < 0 ? undefined : last).join("\n");

                return ok({ path: toolPathOf(resolved.place, resolved.path), version: file.version, lines: lines.length, content });
            }
        }
    },
});

export const memoryCreate = defineTool({
    name: "memory.create",
    description: "메모리 파일 하나를 만들거나 통째로 고쳐 쓴다. 지난 판은 지우지 않고 드라이브의 내력에 남는다. MEMORY.md 가 아니면 frontmatter 의 name · description 이 있어야 한다. 팀 · 프로젝트의 MEMORY.md 는 그 채널의 코디네이터만 고친다.",
    input: Schema.Struct({ path: memoryPath, file_text: fileText }),
    access: "deployment",
    readOnly: false,
    widens: async (input, caller, config) => widensAt(input.path, caller, config),
    run: async (input, caller, config) =>
    {
        const target = await fileTarget(input.path, caller, config);

        if ("fail" in target)
        {
            return fail(target.fail);
        }

        const issue = contentIssue(target.place, target.path, input.file_text);

        if (issue !== undefined)
        {
            return fail(issue);
        }

        const current = await readDriveFile(target.place.space, target.path, bySession(caller), config);

        return writtenOutcome(await writeDriveFile(target.place.space, { path: target.path, content: input.file_text, baseVersion: current?.version ?? 0 }, bySession(caller), config), target.place, target.path);
    },
});

export const memoryStrReplace = defineTool({
    name: "memory.str_replace",
    description: "메모리 파일에서 한 번만 나오는 글(old_str)을 새 글(new_str)로 바꾼다. 없거나 여러 번 나오면 바꾸지 않는다.",
    input: Schema.Struct({ path: memoryPath, old_str: Schema.String.check(Schema.isMinLength(1)), new_str: Schema.String }),
    access: "deployment",
    readOnly: false,
    widens: async (input, caller, config) => widensAt(input.path, caller, config),
    run: async (input, caller, config) =>
        rewrite(input.path, caller, config, (current) =>
        {
            const count = current.split(input.old_str).length - 1;

            return count === 1 ? current.replace(input.old_str, input.new_str) : { fail: count === 0 ? "바꿀 글을 찾지 못했어요. 지금 내용을 읽고 그대로 옮겨 적어 주세요. (old_str, memory_view)" : `바꿀 글이 여러 번 나와요. 앞뒤를 더 붙여 한 번만 나오게 적어 주세요. (old_str, ${count}번)` };
        }),
});

export const memoryInsert = defineTool({
    name: "memory.insert",
    description: "메모리 파일의 insert_line 번째 줄 뒤에 글을 넣는다. 0 이면 맨 앞이다.",
    input: Schema.Struct({ path: memoryPath, insert_line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)), insert_text: Schema.String }),
    access: "deployment",
    readOnly: false,
    widens: async (input, caller, config) => widensAt(input.path, caller, config),
    run: async (input, caller, config) =>
        rewrite(input.path, caller, config, (current) =>
        {
            const lines = current.split("\n");

            if (input.insert_line > lines.length)
            {
                return { fail: `파일에 없는 줄이에요. 파일 안의 줄 번호를 골라 주세요. (insert_line, 0 부터 ${lines.length} 까지)` };
            }

            return [...lines.slice(0, input.insert_line), input.insert_text.replace(/\n$/, ""), ...lines.slice(input.insert_line)].join("\n");
        }),
});

export const memoryDelete = defineTool({
    name: "memory.delete",
    description: "메모리 파일 하나를 지운다. 지운 것도 드라이브의 내력에 판으로 남는다. 폴더는 지우지 않는다.",
    input: Schema.Struct({ path: memoryPath }),
    access: "deployment",
    readOnly: false,
    widens: async (input, caller, config) => widensAt(input.path, caller, config),
    run: async (input, caller, config) =>
    {
        const resolved = resolveMemoryPath(await placesOf(caller, config), input.path);

        if (resolved.kind === "folder" || resolved.kind === "root")
        {
            return fail(FOLDER);
        }

        const target = await fileTarget(input.path, caller, config);

        if ("fail" in target)
        {
            return fail(target.fail);
        }

        const current = await readDriveFile(target.place.space, target.path, bySession(caller), config);

        if (current === undefined)
        {
            return fail(NO_FILE);
        }

        const written = await writeDriveFile(target.place.space, { path: target.path, content: null, baseVersion: current.version }, bySession(caller), config);

        return written?.kind === "written" ? ok({ path: toolPathOf(target.place, target.path), deleted: true }) : writtenOutcome(written, target.place, target.path);
    },
});

export const memoryRename = defineTool({
    name: "memory.rename",
    description: "메모리 파일을 다른 경로로 옮긴다. 새 경로에 이미 파일이 있으면 옮기지 않는다. 다른 자리로도 옮길 수 있고, 그 자리의 규칙(frontmatter · 코디네이터의 MEMORY.md)을 그대로 지난다.",
    input: Schema.Struct({ old_path: memoryPath, new_path: memoryPath }),
    access: "deployment",
    readOnly: false,
    widens: async (input, caller, config) => (await widensAt(input.new_path, caller, config)) ?? widensAt(input.old_path, caller, config),
    run: async (input, caller, config) =>
    {
        const [from, to] = await Promise.all([fileTarget(input.old_path, caller, config), fileTarget(input.new_path, caller, config)]);

        if ("fail" in from || "fail" in to)
        {
            return fail("fail" in from ? from.fail : "fail" in to ? to.fail : NO_PLACE);
        }

        const current = await readDriveFile(from.place.space, from.path, bySession(caller), config);

        if (current === undefined || current.content === null)
        {
            return fail(NO_FILE);
        }

        const issue = contentIssue(to.place, to.path, current.content);

        if (issue !== undefined)
        {
            return fail(issue);
        }

        const written = await writeDriveFile(to.place.space, { path: to.path, content: current.content, baseVersion: 0 }, bySession(caller), config);

        if (written?.kind !== "written")
        {
            return written?.kind === "conflict" ? fail(EXISTS) : writtenOutcome(written, to.place, to.path);
        }

        const removed = await writeDriveFile(from.place.space, { path: from.path, content: null, baseVersion: current.version }, bySession(caller), config);

        return removed?.kind === "written" ? ok({ path: toolPathOf(to.place, to.path), from: toolPathOf(from.place, from.path) }) : writtenOutcome(removed, from.place, from.path);
    },
});

/** 검색이 자리 하나에서 읽는 메모리 파일의 상한 */
const SEARCH_FILES = 60;

export const memorySearch = defineTool({
    name: "memory.search",
    description: "이 대화의 메모리 자리들에서 낱말로 메모리 파일을 찾는다. 이름 · 설명 · 본문에 걸린 정도로 차례를 정하고, 경로 · 이름 · 처음 걸린 줄을 돌려준다. 본문은 memory_view 로 연다.",
    input: Schema.Struct({
        query: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "찾을 낱말들. 빈칸으로 나눈다" }),
        limit: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(20)).annotate({ description: "돌려줄 수(1~20, 기본 10)" })),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const places = await placesOf(caller, config);
        const found = await Promise.all(places.map(async (place) =>
        {
            const entries = ((await listSpace(place.space, bySession(caller), config)) ?? []).filter((entry) => entry.shared === undefined && isMemoryFile(entry.path)).slice(0, SEARCH_FILES);
            const documents = await Promise.all(entries.map(async (entry): Promise<SearchDocument | undefined> =>
            {
                const read = await readDriveFile(place.space, entry.path, bySession(caller), config);

                return read === undefined || read.content === null ? undefined : { path: toolPathOf(place, entry.path), content: read.content, ...(entry.meta === undefined ? {} : { meta: entry.meta }) };
            }));

            return documents.filter((document) => document !== undefined);
        }));
        const documents = found.flat();
        const hits = searchMemory(documents, input.query, input.limit ?? 10);

        return ok({
            hits: hits.map((hit) =>
            {
                const meta = documents.find((document) => document.path === hit.path)?.meta;

                return { path: hit.path, ...(meta?.name === undefined ? {} : { name: meta.name }), line: hit.line, score: hit.score };
            }),
        });
    },
});

export const MEMORY_TOOLS: ReadonlyArray<SystemTool> = [memoryView, memorySearch, memoryCreate, memoryStrReplace, memoryInsert, memoryDelete, memoryRename];
