import { audienceCoversSpace } from "./audience-write";
import { canRead, type SpaceScope } from "./drive";
import { isApprovalPath } from "./memory-compile";
import { channelMemoryRoot, isMemoryPath, MEMORY_INDEX, MEMORY_PROFILE, MEMORY_ROOT, memoryPlaces, type MemoryPlace } from "./memory-folder";
import { inOrg, type Roster } from "./team";
import type { Audience } from "./visibility";

/**
 * 메모리의 날것(capture, 2026-11-06, Living Brain 의 capture). 메모리는 두 길로 쌓인다. 에이전트가 대화 중에 메모리 도구로 바로 쓰는 길과, 대화 ·
 * 파일을 날것으로 쌓아 두고 백그라운드 정리기(compile)가 사실을 뽑아 메모리 파일로 정리하는 길이다
 * (`docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`).
 *
 * | 갈래 | 언제 쌓는가 | 담는 것 |
 * |---|---|---|
 * | `thread_turn` · `thread_closed` | 채널 스레드 · 코디네이터의 채널 세션의 차례가 끝날 때(그 차례에 스레드가 끝났으면 `thread_closed`) | 그 차례의 말과 답 |
 * | `dm_turn` | DM 의 차례가 끝날 때 | 같다 |
 * | `run_turn` | 사람 없이 연 실행(일정 · 웹훅 · 「지금 실행」)의 차례가 끝날 때 | 같다 |
 * | `file` | 사람이 드라이브의 팀 · 프로젝트 공간에 글 파일을 올릴 때 | 가리키는 자리(공간 · 경로 · 판)만 |
 *
 * ⚠ **청중을 함께 적는다.** 날것이 나온 대화를 누가 보는지가 정리기가 쓸 수 있는 자리의 상한이다(`compileTargets`). 비공개 채널 · DM 의 날것은
 *    조직 공개인 에이전트 공간에 오르지 않는다. 청중은 날것을 쌓을 때 정하고, 명부(채널의 공개 여부 · 구성원)는 정리할 때의 것으로 잰다.
 * ⚠ **같은 것을 두 번 쌓지 않는다.** `originRef`(차례 · 파일의 판)가 조직 안에서 하나다.
 * ⚠ 상태는 `pending` → `compiling` → `completed` | `failed` 이다. 잡은 정리기가 죽으면 `compiling` 이 남으므로, 오래된 잡기는 다시 잡는다(`CLAIM_TIMEOUT_MS`).
 */
export const CAPTURE_KINDS = ["thread_turn", "thread_closed", "dm_turn", "run_turn", "file"] as const;

export type CaptureKind = (typeof CAPTURE_KINDS)[number];

export const CAPTURE_STATUSES = ["pending", "compiling", "completed", "failed"] as const;

export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];

/** 날것의 출처. 판마다 출처를 따라가는 고리다 */
export type CaptureSource =
    | { readonly type: "turn"; readonly sessionId: string; readonly turn: number; readonly threadId?: string }
    | { readonly type: "file"; readonly space: SpaceScope; readonly path: string; readonly fileId: string; readonly version: number };

export interface MemoryCapture
{
    readonly id: string;
    readonly tenantId: string;
    readonly kind: CaptureKind;
    /** 차례의 말과 답(`CAPTURE_TEXT_LIMIT` 안). 파일이면 없다(정리할 때 그 판을 읽는다) */
    readonly text?: string;
    readonly source: CaptureSource;
    /** 날것이 나온 대화를 보는 사람들. 파일이면 그 공간의 채널이다 */
    readonly audience: Audience;
    /** 그 차례를 돈 배포. 파일이면 없다 */
    readonly instanceId?: string;
    readonly originRef: string;
    readonly status: CaptureStatus;
    /** 잡은 횟수 */
    readonly attempts: number;
    /** 마지막으로 실패한 까닭(서버 기록용) */
    readonly error?: string;
    readonly createdAt: string;
    readonly updatedAt: string;
    /** `compiling` 으로 잡은 때 */
    readonly claimedAt?: string;
}

export type NewCapture = Pick<MemoryCapture, "id" | "kind" | "source" | "audience" | "originRef" | "createdAt"> & Partial<Pick<MemoryCapture, "text" | "instanceId">>;

/** 차례 하나의 날것에 담는 글의 상한(글자). 넘으면 앞과 끝을 남기고 가운데를 줄인다 */
export const CAPTURE_TEXT_LIMIT = 12_000;

/** 한 날것을 잡는 횟수의 상한. 넘으면 `failed` 로 둔다 */
export const CAPTURE_MAX_ATTEMPTS = 3;

/** 잡은 뒤 이만큼 지나도 `compiling` 이면 다시 잡는다 */
export const CLAIM_TIMEOUT_MS = 10 * 60 * 1000;

export const turnOriginRef = (sessionId: string, turn: number): string => `turn:${sessionId}:${turn}`;

export const fileOriginRef = (fileId: string, version: number): string => `file:${fileId}:${version}`;

/** 차례의 한 마디 */
export interface CapturedLine
{
    readonly who: "user" | "agent";
    readonly text: string;
}

/** 차례의 말과 답을 날것의 글로. 빈 말은 버리고, 상한을 넘으면 앞 · 끝을 남긴다. 담을 것이 없으면 `undefined` 다 */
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

/** 정리기. 그 날것을 낸 배포(없으면 공간 하나의 파일)와 그 날것의 청중이다 */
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
 * - 팀 · 프로젝트의 MEMORY.md 는 그 채널의 코디네이터가 고치는 자리라 쓰지 않는다. DM 의 MEMORY.md 는 정리기가 다듬는다.
 * - 에이전트 공간에는 소유자의 승인을 기다리는 제안(`memory/.proposed/…`)만 둔다.
 *
 * ⚠ 쓰기는 드라이브 API(`writeDriveFile`)가 이 판정 하나로 받는다. 에이전트 공간은 대화에서 쓰지 못하고 조직 소유자와 이 정리기만 쓴다(보안 리뷰 2026-11-06).
 */
export const compilerWrites = (roster: Roster, compiler: CompilerScope, space: SpaceScope, path: string): boolean =>
    compilerReads(roster, compiler, space, path)
    && path !== MEMORY_PROFILE
    && !(path === MEMORY_INDEX && (space.kind === "team" || space.kind === "project"))
    // ⚠ 에이전트 공간에는 바로 쓰지 않고 소유자가 받아들일 제안(`memory/.proposed/…`)만 둔다(2026-11-06). 판정 층에서도 강제해 새 정리 경로가 우회하지 못하게 한다
    && (space.kind !== "agent" || isApprovalPath(path));

/** 그 공간의 메모리를 그 정리기가 맡는가. 배포의 날것은 그 배포의 자리, 배포 없는 날것(파일)은 팀 · 프로젝트 공간이다 */
const compilerOwns = (roster: Roster, compiler: CompilerScope, space: SpaceScope): boolean =>
{
    switch (space.kind)
    {
        case "org":
            return false;
        case "agent":
            return compiler.instanceId === space.instanceId && roster.instanceIds.includes(space.instanceId);
        case "dm":
            return compiler.instanceId === space.instanceId && canRead(roster, { type: "user", userId: space.userId }, space);
        case "team":
        case "project":
            return compiler.instanceId === undefined || canRead(roster, { type: "instance", instanceId: compiler.instanceId }, space);
    }
};

/**
 * 그 날것을 정리해 쓸 수 있는 자리. 배포의 날것이면 그 대화에 메모리를 넣는 자리(`memoryPlaces`) 가운데 청중이 덮는 자리이고, 파일이면 그 파일이 있는
 * 팀 · 프로젝트 공간이다. 앞에 선 자리가 먼저다.
 *
 * ⚠ 비공개 채널의 날것은 그 채널의 자리에만, DM 의 날것은 그 DM 공간에만 간다. 공개 채널과 사람 없는 실행의 날것만 에이전트 공간에 오른다.
 * ⚠ 조직에서 빠진 배포 · 사람의 자리는 없다.
 */
export const compileTargets = (capture: Pick<MemoryCapture, "audience" | "instanceId" | "source">, roster: Roster): ReadonlyArray<MemoryPlace> =>
{
    const scope: CompilerScope = { audience: capture.audience, ...(capture.instanceId === undefined ? {} : { instanceId: capture.instanceId }) };

    if (capture.instanceId !== undefined)
    {
        if (!inOrg(roster, { type: "instance", instanceId: capture.instanceId }))
        {
            return [];
        }

        return memoryPlaces(capture.audience, roster, capture.instanceId).filter((place) => compilerReads(roster, scope, place.space, MEMORY_INDEX));
    }

    if (capture.source.type !== "file")
    {
        return [];
    }

    const space = capture.source.space;
    const place: MemoryPlace | undefined = space.kind === "project"
        ? { kind: "project", root: `${MEMORY_ROOT}/project`, space }
        : space.kind === "team"
            ? { kind: "team", root: channelMemoryRoot("team", roster.teams.find((team) => team.id === space.teamId)?.slug ?? "팀"), space }
            : undefined;

    return place !== undefined && compilerReads(roster, scope, place.space, MEMORY_INDEX) ? [place] : [];
};
