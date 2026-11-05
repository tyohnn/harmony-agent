import { Schema } from "effect";

import { validMemoryPath } from "./memory";
import { isParticipant, isTeamMember, type Actor, type Member, type ProjectStaffing, type Team } from "./team";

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

/** 공간의 목록에 서는 한 줄. 내용은 싣지 않는다 */
export interface DriveEntry
{
    readonly spaceId: string;
    readonly path: string;
    readonly version: number;
    /** 바이트 수 */
    readonly size: number;
    readonly author: FileAuthor;
    readonly updatedAt: string;
}

export interface DriveFile extends DriveEntry
{
    readonly content: string;
}

export interface FileVersion
{
    readonly id: string;
    readonly spaceId: string;
    readonly path: string;
    readonly version: number;
    readonly operation: "created" | "modified" | "deleted";
    readonly content: string | null;
    readonly author: FileAuthor;
    readonly createdAt: string;
}

/** v0 은 내용을 표에 그대로 둔다. 큰 결과물(그림 · PDF)은 객체 저장소로 옮기고 표에는 판만 남긴다 */
export const DRIVE_FILE_LIMIT = 1024 * 1024;

/** 공간 안의 경로로 쓸 수 있는지. 메모리와 같은 규칙이다: 상대 경로이고, 나가지 않고, 빈 조각이 없어야 한다 */
export const validDrivePath = (path: string): boolean => validMemoryPath(path);

export const byteSize = (content: string): number => new TextEncoder().encode(content).length;

export const fitsDrive = (content: string): boolean => byteSize(content) <= DRIVE_FILE_LIMIT;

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

/**
 * 판정에 쓰는 조직의 명부. 서버가 장부에서 읽어 넘긴다.
 *
 * ⚠ 명부에 없는 사람과 에이전트는 조직 밖이다. 팀원 명단이나 초대에 남아 있어도 아무것도 읽지 못한다.
 */
export interface Roster
{
    readonly members: ReadonlyArray<Pick<Member, "userId" | "role">>;
    readonly instanceIds: ReadonlyArray<string>;
    readonly teams: ReadonlyArray<Team>;
    readonly projects: ReadonlyArray<ProjectStaffing & { readonly id: string }>;
}

const inOrg = (roster: Roster, actor: Actor): boolean =>
    actor.type === "user" ? roster.members.some((member) => member.userId === actor.userId) : roster.instanceIds.includes(actor.instanceId);

const isOwner = (roster: Roster, actor: Actor): boolean =>
    actor.type === "user" && roster.members.some((member) => member.userId === actor.userId && member.role === "owner");

const teamOf = (roster: Roster, teamId: string): Team | undefined => roster.teams.find((team) => team.id === teamId);

/** 그 범위가 가리키는 팀이나 프로젝트가 명부에 있는가. 조직의 공용 공간은 늘 있다 */
const exists = (roster: Roster, space: SpaceScope): boolean =>
{
    switch (space.kind)
    {
        case "org":
            return true;
        case "team":
            return teamOf(roster, space.teamId) !== undefined;
        case "project":
            return roster.projects.some((project) => project.id === space.projectId);
    }
};

const participates = (roster: Roster, projectId: string, actor: Actor): boolean =>
{
    const project = roster.projects.find((row) => row.id === projectId);

    return project !== undefined && isParticipant(project, roster.teams, actor);
};

/**
 * 그 공간을 읽을 수 있는가.
 *
 * - 공용 공간: 조직의 사람과 에이전트 모두.
 * - 팀 공간: 그 팀의 팀원. 함께 프로젝트를 하는 다른 팀은 읽지 못한다.
 * - 프로젝트 공간: 참여한 모든 팀의 팀원 · 초대받은 이 · 진행 담당.
 * - 조직의 소유자는 모든 공간을 읽는다. 명부에 없는 팀이나 프로젝트의 공간은 소유자도 읽지 못한다.
 */
export const canRead = (roster: Roster, actor: Actor, space: SpaceScope): boolean =>
{
    if (!inOrg(roster, actor) || !exists(roster, space))
    {
        return false;
    }

    if (isOwner(roster, actor))
    {
        return true;
    }

    switch (space.kind)
    {
        case "org":
            return true;
        case "team":
        {
            const team = teamOf(roster, space.teamId);

            return team !== undefined && isTeamMember(team, actor);
        }
        case "project":
            return participates(roster, space.projectId, actor);
    }
};

/**
 * 그 공간에 쓸 수 있는가.
 *
 * - 공용 공간: 조직의 사람만. 모든 에이전트가 읽는 자리라 에이전트 하나가 쓴 것이 모두에게 번진다.
 * - 팀 공간: 팀의 사람과 팀장 에이전트. 다른 에이전트 팀원은 읽기만 한다. 지침과 틀은 팀 전체가 일하는 방식을 바꾼다.
 * - 프로젝트 공간: 읽을 수 있는 이 모두. 결과물을 쓰는 자리다.
 * - 조직의 소유자는 모든 공간에 쓴다.
 */
export const canWrite = (roster: Roster, actor: Actor, space: SpaceScope): boolean =>
{
    if (!canRead(roster, actor, space))
    {
        return false;
    }

    if (isOwner(roster, actor))
    {
        return true;
    }

    switch (space.kind)
    {
        case "org":
            return actor.type === "user";
        case "team":
            return actor.type === "user" || teamOf(roster, space.teamId)?.leadInstanceId === actor.instanceId;
        case "project":
            return true;
    }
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
