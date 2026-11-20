import { Schema } from "effect";

/**
 * 조직 · 팀 · 프로젝트의 참여(10단계). 조직은 테넌트이고, 팀은 사람과 고용한 에이전트가 함께 있는 상설 단위이며,
 * 프로젝트는 여러 팀이 함께할 수 있는 일 하나다(`docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md` 4번).
 *
 * ⚠ **팀과 프로젝트는 여럿 대 여럿이다.** 프로젝트는 연 팀(`originTeamId`)을 적지만 그것은 템플릿을 선택할 출처일 뿐이고,
 *    참여한 팀들은 같은 자격으로 참여한다.
 * ⚠ **코디네이터(`coordinator`)는 프로젝트마다 하나이고 고용한 에이전트만 맡는다.** 사람은 자동으로 실행되지 못하므로 맡지 못한다. 선택하지 않으면
 *    연 팀의 팀장 에이전트가 맡고, 연 팀에 팀장이 없으면 프로젝트를 열지 않는다. 그래서 코디네이터가 없는 프로젝트는 없다. 바꿀 때는
 *    그 프로젝트에 참여한 에이전트 가운데서 선택하고, 팀 밖의 에이전트를 맡기려면 먼저 초대한다
 *    (`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`).
 */

/**
 * 무엇을 할 수 있는지 판정받는 쪽. 조직의 사람이거나 조직이 고용한 에이전트(코드의 인스턴스)다.
 * 화면과 API 가 받은 값을 이 모양으로 읽으므로 Schema 로 둔다.
 */
export const Actor = Schema.Union([
    Schema.Struct({ type: Schema.Literal("user"), userId: Schema.String }),
    Schema.Struct({ type: Schema.Literal("instance"), instanceId: Schema.String }),
]);

export type Actor = typeof Actor.Type;

/** 고용한 에이전트인 판정받는 쪽. 프로젝트의 코디네이터는 이것만 맡는다 */
export type AgentActor = Extract<Actor, { readonly type: "instance" }>;

/**
 * 채널의 공개 여부(12b). 팀 채널은 팀에, 프로젝트 채널은 프로젝트에 적는다. 공개 채널은 조직의 누구나 읽고 들어올 수 있고, 비공개 채널은
 * 구성원만 본다(`docs/decisions/2026-11-05-조직-안의-채널은-공개와-비공개로-나누고-DM-은-그-사람-것이며-에이전트는-보는-사람의-범위-안에서만-꺼낸다.md`).
 *
 * ⚠ 칸이 없으면 공개다. 12b 전의 팀 · 프로젝트와 파일 DB 의 옛 줄이 그렇다(`visibilityOf`).
 */
export const ChannelVisibility = Schema.Literals(["public", "private"]);

export type ChannelVisibility = typeof ChannelVisibility.Type;

export const visibilityOf = (row: { readonly visibility?: ChannelVisibility }): ChannelVisibility => row.visibility ?? "public";

/** 조직의 사람(`os.member`). 소유자는 조직의 데이터를 책임지는 사람이다 */
export interface Member
{
    readonly tenantId: string;
    readonly userId: string;
    readonly role: "owner" | "member";
    readonly name?: string;
}

export type TeamMember = Actor & { readonly joinedAt: string };

/** 팀. 팀원(사람과 에이전트)과 팀장 에이전트 하나를 둔다. 팀장은 그 팀의 에이전트 팀원 가운데 하나다 */
export interface Team
{
    readonly id: string;
    readonly tenantId: string;
    readonly name: string;
    /** 조직 안에서 유일한 짧은 이름(`team-slug.ts`). 만들 때 DB 가 한 번 짓고, 이름을 바꿔도 그대로다. 메모리 경로 `/memories/team/<슬러그>` 가 쓴다 */
    readonly slug: string;
    readonly leadInstanceId?: string;
    readonly members: ReadonlyArray<TeamMember>;
    /** 팀 채널의 공개 여부. 없으면 공개다 */
    readonly visibility?: ChannelVisibility;
    /** 팀 채널의 목적(200자, `channel-purpose.ts`). 없으면 아직 적은 적이 없고, 빈 글은 비운 것이다 */
    readonly purpose?: string;
    /** 조직마다 하나인 「전체」 팀이면 `true` 다. 다른 팀에는 칸이 없다(아래 `EVERYONE_TEAM_NAME`) */
    readonly everyone?: true;
    readonly createdAt: string;
}

/**
 * 「전체」 팀. 조직마다 하나이고 조직과 함께 서며, 조직의 사람은 모두 그 팀원이다. 조직 전체가 보는 자료는 이 팀의 채널에 둔다
 * (`docs/decisions/2026-11-06-조직마다-전체-팀을-하나-두고-사람은-모두-그-팀원이다.md`).
 *
 * ⚠ **DB 가 지킨다.** 조직을 세우면(`ensureTenant`) DB 가 이 팀을 세우고, 사람을 세우면(`ensureMember`) 그 사람을 이 팀에 넣는다.
 *    조직에서 뺀 사람은 다른 팀처럼 이 팀에서도 빠지고, 다시 들어오면 다시 팀원이 된다.
 * ⚠ 사람은 이 팀에서 빼지 못하고(`teamRemoval`), 팀은 늘 공개이며 삭제하지 못한다. 고용한 에이전트는 다른 팀처럼 더하고 뺀다.
 */
export const EVERYONE_TEAM_NAME = "전체";

export const isEveryoneTeam = (team: Pick<Team, "everyone">): boolean => team.everyone === true;

export type TeamRemoval =
    | { readonly kind: "ok" }
    /** 「전체」 팀의 사람이다. 조직에서 빼야 함께 빠진다 */
    | { readonly kind: "everyone" }
    /** 「전체」 팀의 하모니(운영이 관리하는 고용한 에이전트)다. 「전체」의 자리는 운영이 정한다(2026-11-10) */
    | { readonly kind: "managed" };

/**
 * 그 팀원을 팀에서 뺄 수 있는가. 「전체」 팀의 사람과 하모니는 빼지 못한다.
 *
 * ⚠ 그 고용한 에이전트가 운영이 관리하는 것인지(`managed`)는 호출하는 쪽이 DB 에서 읽어 넘긴다. 커널의 제거하기와 창구의 「팀에서 제거하기」 단추가 이 함수 하나로 판정한다.
 */
export const teamRemoval = (team: Pick<Team, "everyone">, member: Actor, managed = false): TeamRemoval =>
{
    if (!isEveryoneTeam(team))
    {
        return { kind: "ok" };
    }

    return member.type === "user" ? { kind: "everyone" } : managed ? { kind: "managed" } : { kind: "ok" };
};

export type Invitee = Actor & { readonly invitedAt: string };

/** 프로젝트에 누가 참여하는가. 참여한 팀 · 연 팀 · 코디네이터 에이전트 · 따로 초대한 이다 */
export interface ProjectStaffing
{
    readonly teamIds: ReadonlyArray<string>;
    readonly originTeamId?: string;
    readonly coordinator: AgentActor;
    readonly invitees: ReadonlyArray<Invitee>;
    /** 프로젝트 채널의 공개 여부. 참여한 이가 아닌 사람도 보는지를 정한다. 없으면 공개다 */
    readonly visibility?: ChannelVisibility;
}

/**
 * 판정에 쓰는 조직의 명부. 서버가 DB 에서 읽어 넘긴다. 드라이브의 공간(`drive.ts`)과 채널 · 세션을 보는 판정(`visibility.ts`)이 함께 쓴다.
 *
 * ⚠ 명부에 없는 사람과 에이전트는 조직 밖이다. 팀원 명단이나 초대에 남아 있어도 아무것도 읽지 못한다.
 */
export interface Roster
{
    readonly members: ReadonlyArray<Pick<Member, "userId" | "role">>;
    readonly instanceIds: ReadonlyArray<string>;
    readonly teams: ReadonlyArray<Team>;
    /** 조직의 프로젝트. 만든 사람이 그 프로젝트를 다루는 하나뿐인 사람이다(`canControlProject`) */
    readonly projects: ReadonlyArray<ProjectStaffing & { readonly id: string; readonly createdBy: string }>;
    /**
     * 운영이 관리하는 에이전트 정의(하모니)를 가리키는 고용한 에이전트의 번호(2026-11-19). 하모니에게는 에이전트 공간이 없다(`drive.ts` 의 `hasAgentSpace`).
     * 없으면 없는 것이다. 드라이브 · 메모리의 판정에 쓰는 명부는 커널이 늘 싣는다
     */
    readonly managedInstanceIds?: ReadonlyArray<string>;
    /**
     * 고용한 에이전트마다 고용한 사람(2026-11-20, 번호 → 사람). 에이전트 공간은 그 에이전트를 고용한 사람만 읽고 쓴다(`drive.ts`).
     * 없거나 그 번호가 없으면 어느 사람도 그 공간의 주인이 아니다(하모니). 드라이브 · 메모리의 판정에 쓰는 명부는 커널이 늘 싣는다
     */
    readonly hirers?: Readonly<Record<string, string>>;
}

/** 그 고용한 에이전트를 고용한 사람인가(명부의 `hirers`). 번호가 빈 사람은 아니다 */
export const hiredByActor = (roster: Roster, instanceId: string, actor: Actor): boolean =>
    actor.type === "user" && actor.userId !== "" && roster.hirers?.[instanceId] === actor.userId;

export const inOrg = (roster: Roster, actor: Actor): boolean =>
    actor.type === "user" ? roster.members.some((member) => member.userId === actor.userId) : roster.instanceIds.includes(actor.instanceId);

/** 조직의 소유자인가. 드라이브의 모든 공간을 읽고 쓰고, 비공개 채널과 남의 DM 도 본다(12b 는 이 규칙을 바꾸지 않았다) */
export const isOrgOwner = (roster: Roster, actor: Actor): boolean =>
    actor.type === "user" && roster.members.some((member) => member.userId === actor.userId && member.role === "owner");

export const sameActor = (left: Actor, right: Actor): boolean =>
    left.type === "user" ? right.type === "user" && right.userId === left.userId : right.type === "instance" && right.instanceId === left.instanceId;

export const isTeamMember = (team: Pick<Team, "members">, actor: Actor): boolean => team.members.some((member) => sameActor(member, actor));

/** 참여한 팀의 팀원이거나 따로 초대받은 이인가. 코디네이터는 따로 본다 */
const joined = (project: Pick<ProjectStaffing, "teamIds" | "invitees">, teams: ReadonlyArray<Team>, actor: Actor): boolean =>
    project.teamIds.some((teamId) => teams.some((team) => team.id === teamId && isTeamMember(team, actor)))
    || project.invitees.some((invitee) => sameActor(invitee, actor));

/** 코디네이터로 선택할 수 있는가. 참여한 팀의 에이전트 팀원이거나 따로 초대받은 에이전트다. 사람은 선택하지 못한다 */
export const canCoordinate = (project: Pick<ProjectStaffing, "teamIds" | "invitees">, teams: ReadonlyArray<Team>, actor: Actor): boolean =>
    actor.type === "instance" && joined(project, teams, actor);

/** 그 프로젝트에 참여하는가. 참여한 팀의 팀원 · 초대받은 이 · 코디네이터다 */
export const isParticipant = (project: ProjectStaffing, teams: ReadonlyArray<Team>, actor: Actor): boolean =>
    joined(project, teams, actor) || sameActor(project.coordinator, actor);

/**
 * 채널의 코디네이터인가. 팀 채널은 그 팀의 팀장 에이전트가, 프로젝트 채널은 그 프로젝트의 코디네이터 에이전트가 맡는다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`). 코디네이터만 쓰는 시스템 도구를 줄지 이것으로 정한다.
 *
 * ⚠ 어느 채널의 코디네이터인지는 보지 않는다. 그 채널을 맡았는지는 도구가 호출할 때 채널마다 다시 판정한다.
 */
export const isCoordinator = (teams: ReadonlyArray<Pick<Team, "leadInstanceId">>, projects: ReadonlyArray<Pick<ProjectStaffing, "coordinator">>, actor: Actor): boolean =>
    (actor.type === "instance" && teams.some((team) => team.leadInstanceId === actor.instanceId))
    || projects.some((project) => sameActor(project.coordinator, actor));

export type CoordinatorPick =
    | { readonly kind: "picked"; readonly coordinator: AgentActor }
    /** 사람을 선택했다. 코디네이터는 에이전트만 맡는다 */
    | { readonly kind: "human_coordinator" }
    /** 참여한 팀의 팀원도, 초대받은 이도 아닌 에이전트를 선택했다 */
    | { readonly kind: "outsider_coordinator" };

/**
 * 선택한 이가 그 프로젝트의 코디네이터를 맡을 수 있는가. 프로젝트를 열 때와 코디네이터를 바꿀 때 함께 쓴다.
 *
 * ⚠ 사람을 먼저 거절한다. 참여한 팀의 팀원이어도 사람은 맡지 못한다.
 */
export const pickCoordinator = (project: Pick<ProjectStaffing, "teamIds" | "invitees">, teams: ReadonlyArray<Team>, actor: Actor): CoordinatorPick =>
{
    if (actor.type === "user")
    {
        return { kind: "human_coordinator" };
    }

    return joined(project, teams, actor) ? { kind: "picked", coordinator: { type: "instance", instanceId: actor.instanceId } } : { kind: "outsider_coordinator" };
};

/** 프로젝트를 열 때 사람이 선택하는 것 */
export interface ProjectSpec
{
    readonly teamIds: ReadonlyArray<string>;
    /** 연 팀. 없으면 팀 없이 여는 프로젝트다 */
    readonly originTeamId?: string;
    /** 받지 않는다. 넘기면 `coordinator_fixed` 로 거절한다(2026-11-17, 코디네이터는 늘 하모니다) */
    readonly coordinator?: Actor;
}

export type ProjectPlan =
    | { readonly kind: "planned"; readonly teamIds: ReadonlyArray<string>; readonly originTeamId?: string; readonly coordinator: AgentActor }
    | { readonly kind: "unknown_team"; readonly teamId: string }
    /** 코디네이터를 따로 넘겼다. 프로젝트의 코디네이터는 고르지 않는다 */
    | { readonly kind: "coordinator_fixed" }
    /** 조직에 하모니가 없다 */
    | { readonly kind: "no_coordinator" };

/**
 * 새 프로젝트의 팀과 코디네이터를 정한다. 연 팀은 참여한 팀의 맨 앞에 서고, 같은 팀은 한 번만 선다.
 * **코디네이터는 늘 그 조직의 하모니다**(2026-11-17, `docs/decisions/2026-11-17-사이드바에는-프로젝트만-카드로-세운다.md`). 팀과 함께 열어도 팀장이 맡지 않고,
 * 코디네이터를 따로 넘기면 열지 않는다. 하모니가 없는 조직이면 열지 않는다.
 *
 * ⚠ `teams` 는 이 조직의 팀이다. 없는 팀이 하나라도 있으면 열지 않는다.
 */
export const planProject = (spec: ProjectSpec, teams: ReadonlyArray<Team>, harmony: string | undefined): ProjectPlan =>
{
    const teamIds = [...new Set([...(spec.originTeamId === undefined ? [] : [spec.originTeamId]), ...spec.teamIds])];
    const unknown = teamIds.find((teamId) => !teams.some((team) => team.id === teamId));
    const origin = spec.originTeamId === undefined ? {} : { originTeamId: spec.originTeamId };

    if (unknown !== undefined)
    {
        return { kind: "unknown_team", teamId: unknown };
    }

    if (spec.coordinator !== undefined)
    {
        return { kind: "coordinator_fixed" };
    }

    return harmony === undefined ? { kind: "no_coordinator" } : { kind: "planned", teamIds, ...origin, coordinator: { type: "instance", instanceId: harmony } };
};
