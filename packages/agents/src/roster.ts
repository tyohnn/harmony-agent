import { Schema } from "effect";

/**
 * 조직의 사람 · 고용한 에이전트와 프로젝트의 참여(10단계). 조직은 테넌트이고, 프로젝트는 만든 사람 한 명이 하모니와 함께 다루는 일 하나다.
 *
 * ⚠ **팀은 없다**(2026-11-20, `docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md`). 프로젝트는 팀 없이만 열리고, 일을 맡길 에이전트는
 *    프로젝트에 바로 더한다(`invitees`). 하모니와 이야기하는 자리는 사람마다 하나인 기본 프로젝트다(`default-project.ts`).
 * ⚠ **코디네이터(`coordinator`)는 프로젝트마다 하나이고 늘 그 조직의 하모니다**(2026-11-17). 코디네이터를 고르는 길은 없다
 *    (`docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md`).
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
 * 채널의 공개 여부(12b). 프로젝트 채널은 프로젝트에 적는다. 공개 채널은 조직의 누구나 읽고, 비공개 채널은 구성원만 본다
 * (`docs/decisions/2026-11-05-조직-안의-채널은-공개와-비공개로-나누고-DM-은-그-사람-것이며-에이전트는-보는-사람의-범위-안에서만-꺼낸다.md`).
 *
 * ⚠ 칸이 없으면 공개다. 12b 전의 프로젝트와 파일 DB 의 옛 줄이 그렇다(`visibilityOf`).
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

export type Invitee = Actor & { readonly invitedAt: string };

/** 프로젝트에 누가 참여하는가. 코디네이터 에이전트(하모니)와 따로 더한 이다 */
export interface ProjectStaffing
{
    readonly coordinator: AgentActor;
    readonly invitees: ReadonlyArray<Invitee>;
    /** 프로젝트 채널의 공개 여부. 참여한 이가 아닌 사람도 보는지를 정한다. 없으면 공개다 */
    readonly visibility?: ChannelVisibility;
}

/**
 * 판정에 쓰는 조직의 명부. 서버가 DB 에서 읽어 넘긴다. 드라이브의 공간(`drive.ts`)과 채널 · 세션을 보는 판정(`visibility.ts`)이 함께 쓴다.
 *
 * ⚠ 명부에 없는 사람과 에이전트는 조직 밖이다. 프로젝트의 초대에 남아 있어도 아무것도 읽지 못한다.
 */
export interface Roster
{
    readonly members: ReadonlyArray<Pick<Member, "userId" | "role">>;
    readonly instanceIds: ReadonlyArray<string>;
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

/** 조직의 소유자인가. 드라이브의 모든 공간을 읽고 쓰고, 비공개 채널도 본다(12b 는 이 규칙을 바꾸지 않았다) */
export const isOrgOwner = (roster: Roster, actor: Actor): boolean =>
    actor.type === "user" && roster.members.some((member) => member.userId === actor.userId && member.role === "owner");

export const sameActor = (left: Actor, right: Actor): boolean =>
    left.type === "user" ? right.type === "user" && right.userId === left.userId : right.type === "instance" && right.instanceId === left.instanceId;

/** 그 프로젝트에 참여하는가. 따로 더한 이와 코디네이터다 */
export const isParticipant = (project: ProjectStaffing, actor: Actor): boolean =>
    project.invitees.some((invitee) => sameActor(invitee, actor)) || sameActor(project.coordinator, actor);

/**
 * 채널의 코디네이터인가. 프로젝트 채널은 그 프로젝트의 코디네이터 에이전트가 맡는다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`). 코디네이터만 쓰는 시스템 도구를 줄지 이것으로 정한다.
 *
 * ⚠ 어느 채널의 코디네이터인지는 보지 않는다. 그 채널을 맡았는지는 도구가 호출할 때 채널마다 다시 판정한다.
 */
export const isCoordinator = (projects: ReadonlyArray<Pick<ProjectStaffing, "coordinator">>, actor: Actor): boolean =>
    projects.some((project) => sameActor(project.coordinator, actor));

/**
 * 프로젝트를 열 때 사람이 선택하는 것. 팀은 받지 않는다(2026-11-20, 프로젝트는 팀 없이만 열린다).
 *
 * ⚠ 코디네이터는 받지 않는다. 넘기면 `coordinator_fixed` 로 거절한다(2026-11-17, 코디네이터는 늘 하모니다).
 */
export interface ProjectSpec
{
    readonly coordinator?: Actor;
}

export type ProjectPlan =
    | { readonly kind: "planned"; readonly coordinator: AgentActor }
    /** 코디네이터를 따로 넘겼다. 프로젝트의 코디네이터는 고르지 않는다 */
    | { readonly kind: "coordinator_fixed" }
    /** 조직에 하모니가 없다 */
    | { readonly kind: "no_coordinator" };

/**
 * 새 프로젝트의 코디네이터를 정한다. **코디네이터는 늘 그 조직의 하모니다**(2026-11-17, `docs/decisions/2026-11-17-사이드바에는-프로젝트만-카드로-세운다.md`).
 * 코디네이터를 따로 넘기면 열지 않는다. 하모니가 없는 조직이면 열지 않는다. 팀은 2026-11-20 에 걷어 프로젝트는 팀 없이만 열린다.
 */
export const planProject = (spec: ProjectSpec, harmony: string | undefined): ProjectPlan =>
{
    if (spec.coordinator !== undefined)
    {
        return { kind: "coordinator_fixed" };
    }

    return harmony === undefined ? { kind: "no_coordinator" } : { kind: "planned", coordinator: { type: "instance", instanceId: harmony } };
};
