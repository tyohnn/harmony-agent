import { audienceCoversSpace } from "./audience-write";
import { canRead, type SpaceScope } from "./drive";
import { isMemoryPath, MEMORY_INDEX, MEMORY_PROFILE, MEMORY_ROOT, type MemoryPlace } from "./memory-folder";
import { inOrg, type Roster } from "./roster";
import type { Audience } from "./visibility";

/**
 * 메모리의 날것(capture, 2026-11-06, Living Brain 의 capture). 메모리는 두 길로 쌓인다. 에이전트가 대화 중에 메모리 도구로 바로 쓰는 길과, 대화 ·
 * 파일을 날것으로 쌓아 두고 백그라운드 정리기(compile)가 사실을 뽑아 메모리 파일로 정리하는 길이다
 * (`docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`).
 *
 * | 갈래 | 언제 쌓는가 | 담는 것 |
 * |---|---|---|
 * | `thread_turn` · `thread_closed` | 채널 스레드 · 코디네이터의 채널 세션의 턴이 끝날 때(그 턴에 스레드가 끝났으면 `thread_closed`) | 그 턴의 말과 답 |
 * | `dm_turn` | (더는 쌓지 않는다, 2026-11-18) DM 의 턴과 채널 턴의 말한 사람마다의 몫이었다. DM 은 걷었고, 프로젝트의 사람은 주인 한 명이라 그 몫은 프로젝트의 날것과 겹친다 | |
 * | `run_turn` | (더는 쌓지 않는다) 사람 없이 연 실행은 쓸 사람도 채널도 없어 정리할 자리가 없다 | |
 * | `file` | 사람이 드라이브의 프로젝트 공간에 글 파일을 업로드할 때 | 가리키는 자리(공간 · 경로 · 버전)만 |
 *
 * ⚠ **청중을 함께 적는다.** 날것이 나온 대화가 정리기가 쓸 수 있는 자리를 정한다(`compileTargets`: 프로젝트 대화는 그 프로젝트의 메모리뿐이다).
 *    청중은 날것을 쌓을 때 정하고, 명부(프로젝트의 참여)는 정리할 때의 것으로 잰다.
 * ⚠ **같은 것을 두 번 쌓지 않는다.** `originRef`(턴 · 파일의 버전)가 조직 안에서 하나다.
 * ⚠ 상태는 `pending` → `compiling` → `completed` | `failed` 이다. 잡은 정리기가 죽으면 `compiling` 이 남으므로, 오래된 잡기는 다시 잡는다(`CLAIM_TIMEOUT_MS`).
 */
export const CAPTURE_KINDS = ["thread_turn", "thread_closed", "dm_turn", "run_turn", "file"] as const;

export type CaptureKind = (typeof CAPTURE_KINDS)[number];

export const CAPTURE_STATUSES = ["pending", "compiling", "completed", "failed"] as const;

export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];

/** 날것의 출처. 버전마다 출처를 따라가는 고리다 */
export type CaptureSource =
    | { readonly type: "turn"; readonly sessionId: string; readonly turn: number; readonly threadId?: string }
    | { readonly type: "file"; readonly space: SpaceScope; readonly path: string; readonly fileId: string; readonly version: number };

export interface MemoryCapture
{
    readonly id: string;
    readonly tenantId: string;
    readonly kind: CaptureKind;
    /** 턴의 말과 답(`CAPTURE_TEXT_LIMIT` 안). 파일이면 없다(정리할 때 그 버전을 읽는다) */
    readonly text?: string;
    readonly source: CaptureSource;
    /** 날것이 나온 대화를 보는 사람들. 파일이면 그 공간의 채널이다 */
    readonly audience: Audience;
    /** 그 턴을 실행한 고용한 에이전트. 파일이면 없다 */
    readonly instanceId?: string;
    readonly originRef: string;
    readonly status: CaptureStatus;
    /** 잡은 횟수 */
    readonly attempts: number;
    /** 마지막으로 실패한 이유(서버 기록용) */
    readonly error?: string;
    readonly createdAt: string;
    readonly updatedAt: string;
    /** `compiling` 으로 잡은 때 */
    readonly claimedAt?: string;
}

export type NewCapture = Pick<MemoryCapture, "id" | "kind" | "source" | "audience" | "originRef" | "createdAt"> & Partial<Pick<MemoryCapture, "text" | "instanceId">>;

/** 턴 하나의 날것에 담는 글의 상한(글자). 넘으면 앞과 끝을 남기고 가운데를 줄인다 */
export const CAPTURE_TEXT_LIMIT = 12_000;

/** 한 날것을 잡는 횟수의 상한. 넘으면 `failed` 로 둔다 */
export const CAPTURE_MAX_ATTEMPTS = 3;

/** 잡은 뒤 이만큼 지나도 `compiling` 이면 다시 잡는다 */
export const CLAIM_TIMEOUT_MS = 10 * 60 * 1000;

export const turnOriginRef = (sessionId: string, turn: number): string => `turn:${sessionId}:${turn}`;

export const fileOriginRef = (fileId: string, version: number): string => `file:${fileId}:${version}`;

/** 턴의 한 마디 */
export interface CapturedLine
{
    readonly who: "user" | "agent";
    readonly text: string;
}

/** 턴의 말과 답을 날것의 글로. 빈 말은 버리고, 상한을 넘으면 앞 · 끝을 남긴다. 담을 것이 없으면 `undefined` 다 */
export const captureText = (lines: ReadonlyArray<CapturedLine>, limit: number = CAPTURE_TEXT_LIMIT): string | undefined =>
{
    const text = lines
        .map((line) => ({ ...line, text: line.text.trim() }))
        .filter((line) => line.text !== "")
        .map((line) => `${line.who === "user" ? "사람" : "에이전트"}: ${line.text}`)
        .join("\n\n");

    if (text === "")
    {
        return undefined;
    }

    if (text.length <= limit)
    {
        return text;
    }

    const marker = "\n\n…(가운데를 줄였다)…\n\n";
    const half = Math.floor((limit - marker.length) / 2);

    return `${text.slice(0, half)}${marker}${text.slice(text.length - half)}`;
};

/** 실패한 뒤의 상태. 상한까지는 다시 기다리고, 넘으면 실패로 둔다 */
export const afterFailure = (attempts: number): Extract<CaptureStatus, "pending" | "failed"> => (attempts >= CAPTURE_MAX_ATTEMPTS ? "failed" : "pending");

/** 정리기. 그 날것을 낸 고용한 에이전트(없으면 공간 하나의 파일)와 그 날것의 청중이다 */
export interface CompilerScope
{
    readonly instanceId?: string;
    readonly audience: Audience;
}

/**
 * 정리기가 그 공간을 읽어도 되는가. 메모리 폴더 안이고, 그 공간의 메모리를 정리할 자격이 있으며(`compilerOwns`), 그 날것의 청중이 그 공간을 덮어야 한다.
 * MEMORY.md 와 PROFILE.md 도 읽는다.
 */
export const compilerReads = (roster: Roster, compiler: CompilerScope, space: SpaceScope, path: string): boolean =>
    isMemoryPath(path) && compilerOwns(roster, compiler, space) && audienceCoversSpace(compiler.audience, space, roster);

/**
 * 정리기가 그 파일을 써도 되는가(2026-11-06). 읽기의 판정에 둘을 더한다.
 *
 * - PROFILE.md 는 사람이 적는 지시라 쓰지 않는다.
 * - 프로젝트의 MEMORY.md 는 그 프로젝트의 코디네이터가 고치는 자리라 쓰지 않는다.
 *
 * ⚠ 쓰기는 드라이브 API(`writeDriveFile`)가 이 판정 하나로 받는다. **에이전트 공간은 정리기가 읽지도 쓰지도 않는다**(2026-11-08). 그 고용한 에이전트의 모든 대화에 실리고 조직
 *    모두가 읽는 자리라, 한 사람이 심은 말이 남의 대화로 번지는 길을 구조로 닫는다.
 */
export const compilerWrites = (roster: Roster, compiler: CompilerScope, space: SpaceScope, path: string): boolean =>
    compilerReads(roster, compiler, space, path) && path !== MEMORY_PROFILE && path !== MEMORY_INDEX;

/**
 * 그 공간의 메모리를 그 정리기가 맡는가. 프로젝트 공간뿐이다(2026-11-18). 고용한 에이전트의 날것은 그 고용한 에이전트가 참여한 프로젝트, 고용한 에이전트 없는 날것(파일)은 그 프로젝트다.
 * 팀 · DM 공간은 세션이 더는 읽지 않는 자리라 정리기도 쓰지 않는다.
 */
const compilerOwns = (roster: Roster, compiler: CompilerScope, space: SpaceScope): boolean =>
    space.kind === "project" && (compiler.instanceId === undefined || canRead(roster, { type: "instance", instanceId: compiler.instanceId }, space));

/** 그 날것이 나온 프로젝트. 고용한 에이전트의 날것은 청중인 프로젝트 채널, 파일은 그 파일이 있는 프로젝트 공간이다. 그 밖(팀 채널 · 조직 · 사람 · 팀 공간)은 없다 */
const projectOfCapture = (capture: Pick<MemoryCapture, "audience" | "instanceId" | "source">): string | undefined =>
{
    if (capture.instanceId !== undefined)
    {
        return capture.audience.kind === "channel" && capture.audience.channel.kind === "project" ? capture.audience.channel.projectId : undefined;
    }

    return capture.source.type === "file" && capture.source.space.kind === "project" ? capture.source.space.projectId : undefined;
};

/**
 * 그 날것을 정리해 쓸 수 있는 자리(2026-11-18, 사람의 결정). 프로젝트 대화의 날것과 프로젝트 공간에 올린 파일은 그 프로젝트의 메모리에만 정리하고, 그 밖의
 * 날것은 쓸 자리가 없다. 세션의 메모리 자리(`memoryPlaces`: 프로젝트 → 에이전트) 가운데 에이전트 자리는 정리기가 쓰지 않으므로 프로젝트 자리만 남는다.
 *
 * ⚠ 에이전트 공간에는 어떤 날것도 오르지 않는다(2026-11-08).
 * ⚠ 조직에서 빠진 고용한 에이전트와 그 프로젝트에 참여하지 않은 고용한 에이전트의 자리는 없다.
 */
export const compileTargets = (capture: Pick<MemoryCapture, "audience" | "instanceId" | "source">, roster: Roster): ReadonlyArray<MemoryPlace> =>
{
    const projectId = projectOfCapture(capture);

    if (projectId === undefined || (capture.instanceId !== undefined && !inOrg(roster, { type: "instance", instanceId: capture.instanceId })))
    {
        return [];
    }

    const scope: CompilerScope = { audience: capture.audience, ...(capture.instanceId === undefined ? {} : { instanceId: capture.instanceId }) };
    const place: MemoryPlace = { kind: "project", root: `${MEMORY_ROOT}/project`, space: { kind: "project", projectId } };

    return compilerReads(roster, scope, place.space, MEMORY_INDEX) ? [place] : [];
};
