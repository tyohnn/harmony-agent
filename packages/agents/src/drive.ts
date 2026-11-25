import { Schema } from "effect";

import type { ChannelScope } from "./channel";
import { DRIVE_FILE_LIMIT, mediaTypeOf, type DriveBlob } from "./drive-bytes";
import { validMemoryPath } from "./memory";
import type { MemoryMeta } from "./memory-meta";
import { hiredByActor, inOrg, isOrgOwner, type Actor, type Roster } from "./roster";
import { isChannelMember, seesChannel } from "./visibility";

/**
 * 조직 드라이브(10단계). 조직마다 드라이브가 하나 있고, 그 안이 권한으로 나뉜 공간이다: 공용 공간 하나, 프로젝트마다 프로젝트 공간 하나,
 * 고용한 에이전트마다 에이전트 공간 하나(`docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md` 3 · 4번).
 *
 * ⚠ **팀 공간은 없다**(2026-11-20, 팀을 걷었다). 드라이브의 공간은 프로젝트와 에이전트 둘이고(공용 공간은 드라이브의 뿌리다), DM 공간은 지난 줄로 남는다.
 * ⚠ **쓰기는 모두 서버의 드라이브 API 를 지나고, 누가 어느 공간을 읽고 쓰는지는 `canRead` · `canWrite` 하나가 정한다.**
 *    에이전트의 샌드박스에는 공간이 읽기 전용으로 붙고, 결과는 그 API 로 쓴다.
 * ⚠ **파일은 바꿀 때마다 불변 버전이 쌓인다**(메모리의 버전과 같다). 버전 번호는 파일마다 1 부터 오르고, 삭제한 것도 버전 하나이며,
 *    누가 썼는지(세션 · 사람 · 앱)를 적는다.
 * ⚠ **에이전트 공간(`agent`)과 DM 공간(`dm`)도 조직 드라이브의 칸이다**(2026-11-06, 사람의 결정). 에이전트 공간은 고용한 에이전트마다 하나이고
 *    조직의 사람과 그 고용한 에이전트가 읽고 조직 소유자만 쓴다(보안 리뷰 2026-11-06). DM 공간은 (사람, 고용한 에이전트)마다 하나이고 그 사람과 그 고용한 에이전트만 읽고 쓴다. 소유자도 보지 못한다.
 *    에이전트의 메모리는 이 공간들의 `memory/` 폴더다(`memory.ts`).
 * ⚠ 공간의 범위(`SpaceScope`)의 `kind` 넷(`org` · `project` · `agent` · `dm`)은 DB 의 `drive_space_kind_check` · `drive_space_check` 와 짝이다
 *    (`20261123001000_drop_teams.sql` 이 팀 공간 `team` 과 그 칸 · 줄을 지웠다). 한쪽을 고치면 다른 쪽도 고친다.
 */
export const SpaceScope = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("org") }),
    Schema.Struct({ kind: Schema.Literal("project"), projectId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("agent"), instanceId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("dm"), instanceId: Schema.String, userId: Schema.String }),
]);

export type SpaceScope = typeof SpaceScope.Type;

export interface DriveSpace
{
    readonly id: string;
    readonly tenantId: string;
    readonly scope: SpaceScope;
    readonly createdAt: string;
    /**
     * Higgs 에 둔 공간에서 색인(`drive_file` · `drive_file_version` 의 줄)이 마지막으로 맞춘 commit(2026-11-25). 색인은 Higgs main 의 tree 와 견주어 맞춘다.
     * 칸이 없으면 아직 맞춘 적이 없다. 바꾸는 길은 비교 후 교체(`setIndexedCommit`) 하나다
     */
    readonly indexedCommit?: string;
}

/**
 * 파일을 쓴 이. Managed Agents 의 메모리 버전처럼 `*_actor` 로 적는다. 세션이 쓴 것은 그 세션을 실행한 고용한 에이전트를 함께 적어,
 * 세션을 삭제한 뒤에도 어느 에이전트가 썼는지 남긴다. 앱은 7단계(App SDK)의 `drive.*` 권한으로 쓴다.
 */
export type FileAuthor =
    | { readonly type: "session_actor"; readonly sessionId: string; readonly instanceId: string }
    | { readonly type: "user_actor"; readonly userId: string }
    | { readonly type: "app_actor"; readonly appId: string }
    /**
     * 시스템(2026-11-25). Higgs 에 둔 공간의 색인을 맞추다 이 서버가 쓰지 않은 변경(바깥에서 Higgs 에 쓴 것)을 만났을 때의 쓴 이다. 누가 썼는지 모르므로
     * 맞추기를 부른 이의 이름으로 적지 않는다
     */
    | { readonly type: "system_actor" }
    /**
     * 백그라운드 정리기(2026-11-06). 날것(capture) 하나를 정리해 쓴 버전이다. 그 capture 가 출처(세션 · 스레드 · 파일)를 들고 있어 버전마다 출처를 따라간다.
     * 고용한 에이전트의 날것이면 그 고용한 에이전트를 함께 적는다
     */
    | {
        readonly type: "compiler_actor";
        readonly captureId: string;
        readonly instanceId?: string;
        /** 한 번에 모아 쓴 다른 날것들(2026-11-12). 시계 한 번에 같은 자리로 간 날것은 파일마다 버전 하나로 쓰고, 첫 날것 밖의 출처를 여기에 적는다 */
        readonly alsoCaptureIds?: ReadonlyArray<string>;
    };

/**
 * Higgs 가 든 바이트의 자리(2026-11-25). 바이트와 이력은 Higgs 에 있고, 버전의 줄은 Higgs main 에서 만든 색인이라 그 바이트가 들어간 commit 과
 * Higgs 가 셈한 해시를 적는다. 바이트는 그 commit 에 연 Higgs 세션으로 읽는다.
 */
export interface HiggsBody
{
    readonly kind: "higgs";
    /** 그 바이트가 들어간 Higgs commit */
    readonly commit: string;
    /** Higgs 가 셈한 바이트의 해시. 같은 바이트인지는 이것으로 잰다 */
    readonly hash: string;
    /** 바이트 수 */
    readonly size: number;
    readonly mediaType: string;
}

/**
 * 버전의 몸. 바이트 저장소로 옮긴 버전은 바이트의 자리(`stored`)를, 옮기기 전의 버전(v0 에 글로 표에 둔 것)은 그 글(`inline`)을,
 * Higgs 에 둔 공간의 버전은 Higgs 의 자리(`higgs`)를 든다.
 *
 * ⚠ native 공간에 새로 쓰는 버전은 늘 `stored` 다. `inline` 은 처음 읽힐 때나 옮기는 스크립트가 실행될 때 `stored` 로 바뀌고(`moveDriveVersion`), 바뀌는
 *    동안에도 그 글로 그대로 읽힌다.
 * ⚠ `higgs` 는 바이트 저장소의 키가 없다. 바이트 저장소로 읽지 않고 Higgs 포트로 읽는다.
 */
export type DriveBody =
    | { readonly kind: "stored"; readonly blob: DriveBlob }
    | { readonly kind: "inline"; readonly text: string }
    | HiggsBody;

/**
 * 메모리 파일(`memory/*.md`)의 frontmatter 에서 읽은 것과 DB 에만 두는 칸(읽은 때 · 충돌, 2026-11-06, `memory-meta.ts`). 드라이브 쓰기가 적어 두어
 * 메모리의 목록이 바이트 저장소를 열지 않고 나온다. 칸이 없는 줄(`meta` 없음)은 아직 읽지 않은 것이다.
 */
export type DriveFileMeta = MemoryMeta;

/** 공간의 목록에 서는 한 줄. 내용은 싣지 않는다 */
export interface DriveEntry
{
    readonly spaceId: string;
    /**
     * 파일의 번호. 처음 쓸 때 서고, 고치거나 삭제했다 다시 써도 같은 경로에서는 그대로다. 경로를 바꾸는 연산이 서면 번호가 파일을 따라가고,
     * 공유 같은 다른 표는 경로가 아니라 이 번호를 가리킨다. 바이트 저장소의 객체 키에도 이 번호가 들어간다
     */
    readonly fileId: string;
    readonly path: string;
    readonly version: number;
    /** 바이트 수 */
    readonly size: number;
    /** 미디어 형식. 옮기기 전의 버전은 경로의 확장자로 선택한 글의 형식이다 */
    readonly mediaType: string;
    readonly author: FileAuthor;
    readonly updatedAt: string;
    /** 지금 버전의 frontmatter. 메모리 파일만 적고, 없으면 아직 읽지 않았다 */
    readonly meta?: DriveFileMeta;
}

/** DB 의 지금 파일 한 줄. 내용 대신 몸(`body`)을 든다. 바이트를 읽는 일은 커널의 드라이브 API 가 바이트 저장소에서 한다 */
export interface DriveFile extends DriveEntry
{
    readonly body: DriveBody;
}

export interface FileVersion
{
    readonly id: string;
    readonly spaceId: string;
    readonly fileId: string;
    readonly path: string;
    readonly version: number;
    readonly operation: "created" | "modified" | "deleted";
    /** 삭제한 버전은 `null` 이다 */
    readonly body: DriveBody | null;
    readonly author: FileAuthor;
    readonly createdAt: string;
}

/** 옮기기 전의 버전(`inline`) 하나. 옮기는 스크립트와 처음 읽을 때의 옮기기가 이것을 바이트 저장소에 둔다 */
export interface InlineVersion
{
    readonly id: string;
    readonly spaceId: string;
    readonly fileId: string;
    readonly path: string;
    readonly version: number;
    readonly text: string;
}

export { DRIVE_FILE_LIMIT, DRIVE_TEXT_LIMIT } from "./drive-bytes";

/** 공간 안의 경로로 쓸 수 있는지. 메모리와 같은 규칙이다: 상대 경로이고, 나가지 않고, 빈 조각이 없어야 한다 */
export const validDrivePath = (path: string): boolean => validMemoryPath(path);

export const byteSize = (content: string): number => new TextEncoder().encode(content).length;

/** 글 하나가 파일 하나의 상한(`DRIVE_FILE_LIMIT`) 안인가 */
export const fitsDrive = (content: string): boolean => byteSize(content) <= DRIVE_FILE_LIMIT;

/** 몸의 바이트 수 */
export const bodySize = (body: DriveBody): number =>
{
    switch (body.kind)
    {
        case "stored":
            return body.blob.size;
        case "inline":
            return byteSize(body.text);
        case "higgs":
            return body.size;
    }
};

/** 몸의 미디어 형식. 옮기기 전의 버전은 경로의 확장자로 선택한 글의 형식이다 */
export const bodyMediaType = (body: DriveBody, path: string): string =>
{
    switch (body.kind)
    {
        case "stored":
            return body.blob.mediaType;
        case "inline":
            return mediaTypeOf(path);
        case "higgs":
            return body.mediaType;
    }
};

/**
 * 두 몸이 같은 바이트와 형식인가. 옮기기 전의 버전은 글끼리만 견준다(해시를 셈하지 않는 DB 도 같은 답을 내게).
 * Higgs 의 몸은 해시와 형식으로 견주고 commit 은 보지 않는다. 다른 commit 에 들어간 같은 바이트는 바뀌지 않은 것이다. 갈래가 다른 몸은 늘 다르다
 */
export const sameBody = (left: DriveBody, right: DriveBody): boolean =>
{
    switch (left.kind)
    {
        case "stored":
            return right.kind === "stored" && left.blob.sha256 === right.blob.sha256 && left.blob.mediaType === right.blob.mediaType;
        case "inline":
            return right.kind === "inline" && left.text === right.text;
        case "higgs":
            return right.kind === "higgs" && left.hash === right.hash && left.mediaType === right.mediaType;
    }
};

/**
 * 쓰기가 받는 바이트의 자리를 버전의 몸으로. 바이트 저장소의 자리(`DriveBlob`)는 `stored` 이고, Higgs 의 몸은 그대로다
 */
export const writtenBody = (blob: DriveBlob | HiggsBody): DriveBody => ("kind" in blob ? blob : { kind: "stored", blob });

export const sameScope = (left: SpaceScope, right: SpaceScope): boolean =>
{
    switch (left.kind)
    {
        case "org":
            return right.kind === "org";
        case "project":
            return right.kind === "project" && right.projectId === left.projectId;
        case "agent":
            return right.kind === "agent" && right.instanceId === left.instanceId;
        case "dm":
            return right.kind === "dm" && right.instanceId === left.instanceId && right.userId === left.userId;
    }
};

export type { Roster } from "./roster";

type ChannelSpace = Extract<SpaceScope, { readonly kind: "project" }>;

/** 프로젝트 공간의 채널 */
const channelOf = (space: ChannelSpace): ChannelScope => ({ kind: "project", projectId: space.projectId });

/** 프로젝트 공간이 짝을 이루는 채널. 공용 · 에이전트 · DM 공간은 채널이 없다 */
export const channelOfSpace = (space: SpaceScope): ChannelScope | undefined =>
{
    switch (space.kind)
    {
        case "org":
        case "agent":
        case "dm":
            return undefined;
        case "project":
            return channelOf(space);
    }
};

/**
 * 그 공간을 읽을 수 있는가.
 *
 * - 공용 공간: 조직의 사람과 에이전트 모두.
 * - 프로젝트 공간: 그 채널을 볼 수 있는 이(`seesChannel`, 12b). 채널을 볼 수 있는 사람이 곧 그 공간을 읽을 수 있는 사람이다.
 *   공개 채널이면 조직의 사람 모두, 비공개 채널이면 그 채널의 구성원(더한 이 · 코디네이터)이다. 에이전트는 공개 여부와 상관없이 구성원인 채널의 공간만 읽는다.
 * - 에이전트 공간: 그 에이전트를 고용한 사람과 그 고용한 에이전트(2026-11-20, 사람의 결정). 조직 소유자도 남의 에이전트 공간은 읽지 못한다.
 *   다른 고용한 에이전트는 읽지 않는다. 고용한 에이전트끼리 기억이 섞이지 않게 한다.
 *   하모니에게는 에이전트 공간이 없다(`hasAgentSpace`, 2026-11-19). 아무도 읽지 못하고 그래서 쓰지도 공유의 대상으로 삼지도 못한다.
 * - DM 공간: 그 사람과 그 고용한 에이전트뿐이다. 조직의 소유자도 읽지 못한다(사람의 결정, 2026-11-06).
 * - 조직의 소유자는 DM 공간 · 남의 에이전트 공간 밖의 모든 공간을 읽는다. 명부에 없는 프로젝트 · 고용한 에이전트의 공간은 소유자도 읽지 못한다.
 */
export const canRead = (roster: Roster, actor: Actor, space: SpaceScope): boolean =>
{
    switch (space.kind)
    {
        case "org":
            return inOrg(roster, actor);
        case "agent":
            return hasAgentSpace(roster, space.instanceId) && inOrg(roster, actor)
                && (actor.type === "user" ? hiredByActor(roster, space.instanceId, actor) : actor.instanceId === space.instanceId);
        case "dm":
            return inOrg(roster, { type: "user", userId: space.userId })
                && inOrg(roster, { type: "instance", instanceId: space.instanceId })
                && (actor.type === "user" ? actor.userId === space.userId : actor.instanceId === space.instanceId);
        case "project":
            return seesChannel(roster, actor, channelOf(space));
    }
};

/**
 * 그 공간에 쓸 수 있는가.
 *
 * - 공용 공간: 조직의 사람만. 모든 에이전트가 읽는 자리라 에이전트 하나가 쓴 것이 모두에게 번진다.
 * - 프로젝트 공간: 사람은 그 프로젝트를 만든 사람만 쓴다(2026-11-18, `canControlProject`). 소유자 · 초대받은 사람은 읽기만 한다.
 *   에이전트는 그 채널의 구성원이면 쓴다. 그 프로젝트의 턴(만든 사람이 실행 주체다)이 결과를 쓰는 자리다.
 * - 에이전트 공간: 그 에이전트를 고용한 사람만(2026-11-20, 조직 소유자에서 바꿨다). 그 고용한 에이전트의 세션도 대화 중에는 쓰지 못한다(보안 리뷰 2026-11-06, 사람의 결정). 공개 채널의 누구나 시켜서
 *   쓴 것이 다른 사람의 DM 턴에 실려 지시를 심는 통로가 되기 때문이다. 어디서나 쓸 일솜씨는 백그라운드 정리기(시스템)가 정리한다.
 * - DM 공간: 읽는 이(그 사람과 그 고용한 에이전트)가 쓴다.
 * - 조직의 소유자는 남이 만든 프로젝트의 공간 · 에이전트 공간 밖에서 읽을 수 있는 모든 공간에 쓴다.
 */
export const canWrite = (roster: Roster, actor: Actor, space: SpaceScope): boolean =>
{
    if (!canRead(roster, actor, space))
    {
        return false;
    }

    if (space.kind === "project" && actor.type === "user")
    {
        return roster.projects.find((project) => project.id === space.projectId)?.createdBy === actor.userId;
    }

    if (space.kind === "agent")
    {
        return hiredByActor(roster, space.instanceId, actor);
    }

    if (space.kind === "dm" || isOrgOwner(roster, actor))
    {
        return true;
    }

    switch (space.kind)
    {
        case "org":
            return actor.type === "user";
        case "project":
            return isChannelMember(roster, channelOf(space), actor);
    }
};

/**
 * 그 고용한 에이전트에게 에이전트 공간이 있는가. 명부의 고용한 에이전트에게는 있고, 하모니(명부의 `managedInstanceIds`)에게는 없다(2026-11-19, 사람의 결정).
 * 하모니는 운영의 에이전트라 조직마다의 기억을 갖지 않고 프로젝트의 메모리만 쓴다. 규칙 전에 선 그 공간의 줄은 DB 에 남아도 아무도 읽고 쓰지 않는다.
 */
export const hasAgentSpace = (roster: Roster, instanceId: string): boolean =>
    roster.instanceIds.includes(instanceId) && !(roster.managedInstanceIds ?? []).includes(instanceId);

/** 호출한 이가 읽을 수 있는 공간 하나와, 그 공간에 쓸 수 있는지 */
export interface ReadableSpace
{
    readonly scope: SpaceScope;
    readonly writable: boolean;
}

/**
 * 호출한 이가 읽을 수 있는 공간. 공용 공간, 명부의 프로젝트 차례로 싣는다. 에이전트가 드라이브 도구로 어느 공간을
 * 쓸 수 있는지 알아내는 자리고, 사람이 파일을 공유할 대상을 선택하는 자리다.
 *
 * ⚠ 판정은 `canRead` · `canWrite` 를 그대로 호출한다. 여기서 따로 정하면 목록과 문이 어긋난다.
 * ⚠ 에이전트 공간과 DM 공간은 싣지 않는다(2026-11-06). 두 공간은 메모리를 담는 칸이라 에이전트는 메모리 도구로, 사람은 고용한 에이전트 화면에서 그
 *    공간을 가리켜 연다. 고용한 에이전트마다 · 사람마다 서는 공간을 모두 늘어놓으면 목록과 공유의 대상이 덮인다.
 */
export const readableSpaces = (roster: Roster, actor: Actor): ReadonlyArray<ReadableSpace> =>
    [
        { kind: "org" } as const,
        ...roster.projects.map((project) => ({ kind: "project", projectId: project.id } as const)),
    ]
        .filter((scope) => canRead(roster, actor, scope))
        .map((scope) => ({ scope, writable: canWrite(roster, actor, scope) }));
