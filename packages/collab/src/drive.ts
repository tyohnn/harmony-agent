import { Schema } from "effect";

import type { ChannelScope } from "./channel";
import { DRIVE_FILE_LIMIT, DRIVE_TEXT_LIMIT, mediaTypeOf, type DriveBlob } from "./drive-bytes";
import { validMemoryPath } from "@os-playground/agents";
import { type Actor } from "@os-playground/org";
import { inOrg, isOrgOwner, type Roster } from "./team";
import { isChannelMember, seesChannel } from "./visibility";

/**
 * 조직 드라이브(10단계). 조직마다 드라이브가 하나 있고, 그 안이 권한으로 나뉜 공간이다: 공용 공간 하나, 팀마다 팀 공간 하나,
 * 프로젝트마다 프로젝트 공간 하나(`docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md` 3 · 4번).
 *
 * ⚠ **프로젝트 공간은 어느 팀 아래가 아니라 조직 드라이브 바로 아래에 있다.** 프로젝트 하나에 여러 팀이 참여하기 때문이다.
 * ⚠ **쓰기는 모두 서버의 드라이브 API 를 지나고, 누가 어느 공간을 읽고 쓰는지는 `canRead` · `canWrite` 하나가 정한다.**
 *    에이전트의 샌드박스에는 공간이 읽기 전용으로 붙고, 결과는 그 API 로 쓴다.
 * ⚠ **파일은 바꿀 때마다 불변 판이 쌓인다**(메모리의 판과 같다). 판 번호는 파일마다 1 부터 오르고, 지운 것도 판 하나이며,
 *    누가 썼는지(세션 · 사람 · 앱)를 적는다.
 * ⚠ 에이전트의 홈 Drive(메모리 포함)는 조직 드라이브의 공간이 아니다. 배포마다 따로 붙는다.
 */
export const SpaceScope = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("org") }),
    Schema.Struct({ kind: Schema.Literal("team"), teamId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("project"), projectId: Schema.String }),
]);

export type SpaceScope = typeof SpaceScope.Type;

export interface DriveSpace
{
    readonly id: string;
    readonly tenantId: string;
    readonly scope: SpaceScope;
    readonly createdAt: string;
}

/**
 * 파일을 쓴 이. Managed Agents 의 메모리 판처럼 `*_actor` 로 적는다. 세션이 쓴 것은 그 세션을 돌린 배포를 함께 적어,
 * 세션을 지운 뒤에도 어느 에이전트가 썼는지 남긴다. 앱은 7단계(App SDK)의 `drive.*` 권한으로 쓴다.
 */
export type FileAuthor =
    | { readonly type: "session_actor"; readonly sessionId: string; readonly instanceId: string }
    | { readonly type: "user_actor"; readonly userId: string }
    | { readonly type: "app_actor"; readonly appId: string };

/**
 * 판의 몸. 바이트 저장소로 옮긴 판은 바이트의 자리(`stored`)를, 옮기기 전의 판(v0 에 글로 표에 둔 것)은 그 글(`inline`)을 든다.
 *
 * ⚠ 새로 쓰는 판은 늘 `stored` 다. `inline` 은 처음 읽힐 때나 옮기는 스크립트가 돌 때 `stored` 로 바뀌고(`moveDriveVersion`), 바뀌는
 *    동안에도 그 글로 그대로 읽힌다.
 */
export type DriveBody =
    | { readonly kind: "stored"; readonly blob: DriveBlob }
    | { readonly kind: "inline"; readonly text: string };

/** 공간의 목록에 서는 한 줄. 내용은 싣지 않는다 */
export interface DriveEntry
{
    readonly spaceId: string;
    /**
     * 파일의 번호. 처음 쓸 때 서고, 고치거나 지웠다 다시 써도 같은 경로에서는 그대로다. 경로를 바꾸는 연산이 서면 번호가 파일을 따라가고,
     * 공유 같은 다른 표는 경로가 아니라 이 번호를 가리킨다. 바이트 저장소의 객체 열쇠에도 이 번호가 들어간다
     */
    readonly fileId: string;
    readonly path: string;
    readonly version: number;
    /** 바이트 수 */
    readonly size: number;
    /** 미디어 형식. 옮기기 전의 판은 경로의 확장자로 고른 글의 형식이다 */
    readonly mediaType: string;
    readonly author: FileAuthor;
    readonly updatedAt: string;
}

/** 장부의 지금 파일 한 줄. 내용 대신 몸(`body`)을 든다. 바이트를 읽는 일은 커널의 드라이브 API 가 바이트 저장소에서 한다 */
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
    /** 지운 판은 `null` 이다 */
    readonly body: DriveBody | null;
    readonly author: FileAuthor;
    readonly createdAt: string;
}

/** 옮기기 전의 판(`inline`) 하나. 옮기는 스크립트와 처음 읽을 때의 옮기기가 이것을 바이트 저장소에 둔다 */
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

/** 글 하나가 글로 주고받는 상한(`DRIVE_TEXT_LIMIT`, 1MB) 안인가. 팀 템플릿의 틀처럼 글로만 받는 자리가 쓴다 */
export const fitsText = (content: string): boolean => byteSize(content) <= DRIVE_TEXT_LIMIT;

/** 몸의 바이트 수 */
export const bodySize = (body: DriveBody): number => (body.kind === "stored" ? body.blob.size : byteSize(body.text));

/** 몸의 미디어 형식. 옮기기 전의 판은 경로의 확장자로 고른 글의 형식이다 */
export const bodyMediaType = (body: DriveBody, path: string): string => (body.kind === "stored" ? body.blob.mediaType : mediaTypeOf(path));

/** 두 몸이 같은 바이트와 형식인가. 옮기기 전의 판은 글끼리만 견준다(해시를 셈하지 않는 장부도 같은 답을 내게) */
export const sameBody = (left: DriveBody, right: DriveBody): boolean =>
    left.kind === "stored" && right.kind === "stored"
        ? left.blob.sha256 === right.blob.sha256 && left.blob.mediaType === right.blob.mediaType
        : left.kind === "inline" && right.kind === "inline" && left.text === right.text;

export const sameScope = (left: SpaceScope, right: SpaceScope): boolean =>
{
    switch (left.kind)
    {
        case "org":
            return right.kind === "org";
        case "team":
            return right.kind === "team" && right.teamId === left.teamId;
        case "project":
            return right.kind === "project" && right.projectId === left.projectId;
    }
};

export type { Roster } from "./team";

/** 팀 · 프로젝트 공간이 짝을 이루는 채널. 공용 공간은 채널이 없다 */
export const channelOfSpace = (space: SpaceScope): ChannelScope | undefined =>
{
    switch (space.kind)
    {
        case "org":
            return undefined;
        case "team":
            return { kind: "team", teamId: space.teamId };
        case "project":
            return { kind: "project", projectId: space.projectId };
    }
};

/**
 * 그 공간을 읽을 수 있는가.
 *
 * - 공용 공간: 조직의 사람과 에이전트 모두.
 * - 팀 · 프로젝트 공간: 그 채널을 볼 수 있는 이(`seesChannel`, 12b). 채널을 볼 수 있는 사람이 곧 그 공간을 읽을 수 있는 사람이다.
 *   공개 채널이면 조직의 사람 모두, 비공개 채널이면 그 채널의 구성원(팀 채널은 팀원, 프로젝트 채널은 참여한 팀의 팀원 · 초대받은 이 ·
 *   진행 담당)이다. 에이전트는 공개 여부와 상관없이 구성원인 채널의 공간만 읽는다.
 * - 조직의 소유자는 모든 공간을 읽는다. 명부에 없는 팀이나 프로젝트의 공간은 소유자도 읽지 못한다.
 */
export const canRead = (roster: Roster, actor: Actor, space: SpaceScope): boolean =>
{
    const channel = channelOfSpace(space);

    return channel === undefined ? inOrg(roster, actor) : seesChannel(roster, actor, channel);
};

/**
 * 그 공간에 쓸 수 있는가.
 *
 * - 공용 공간: 조직의 사람만. 모든 에이전트가 읽는 자리라 에이전트 하나가 쓴 것이 모두에게 번진다.
 * - 팀 · 프로젝트 공간: 그 채널의 구성원 모두. 팀 공간은 그 팀의 사람과 에이전트 팀원이 어디에나 쓴다(사람의 결정, 10a 의 「팀장만」을 바꿨다).
 *   팀원이 결과를 쓸 자리가 없으면 홈 폴더에 써서 팀이 읽지 못한다. 프로젝트 공간은 그 프로젝트에 참여한 이 모두다.
 * - 공개 채널의 공간을 읽는 구성원 밖의 사람은 쓰지 못한다. 채널에 들어오면 쓴다.
 * - 조직의 소유자는 모든 공간에 쓴다.
 */
export const canWrite = (roster: Roster, actor: Actor, space: SpaceScope): boolean =>
{
    if (!canRead(roster, actor, space))
    {
        return false;
    }

    if (isOrgOwner(roster, actor))
    {
        return true;
    }

    const channel = channelOfSpace(space);

    if (channel === undefined)
    {
        return actor.type === "user";
    }

    return isChannelMember(roster, channel, actor);
};

/** 부른 이가 읽을 수 있는 공간 하나와, 그 공간에 쓸 수 있는지 */
export interface ReadableSpace
{
    readonly scope: SpaceScope;
    readonly writable: boolean;
}

/**
 * 부른 이가 읽을 수 있는 공간. 공용 공간, 명부의 팀 차례, 명부의 프로젝트 차례로 싣는다. 에이전트가 드라이브 도구로 어느 공간을
 * 쓸 수 있는지 알아내는 자리다.
 *
 * ⚠ 판정은 `canRead` · `canWrite` 를 그대로 부른다. 여기서 따로 정하면 목록과 문이 어긋난다.
 */
export const readableSpaces = (roster: Roster, actor: Actor): ReadonlyArray<ReadableSpace> =>
    [
        { kind: "org" } as const,
        ...roster.teams.map((team) => ({ kind: "team", teamId: team.id } as const)),
        ...roster.projects.map((project) => ({ kind: "project", projectId: project.id } as const)),
    ]
        .filter((scope) => canRead(roster, actor, scope))
        .map((scope) => ({ scope, writable: canWrite(roster, actor, scope) }));
