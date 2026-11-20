/**
 * 사이드바가 그리는 목록 넷(세션 · 프로젝트 · 팀 · 고용한 에이전트)의 모양과 가드. 셸이 서버에서 창구의 답을 읽어(`loadShell`) 이 가드로 접는다.
 * 받는 이 없이 연 `/sessions` 는 페이지가 서버에서 세션 목록만 따로 읽는다(`navSessionsOf`).
 *
 * ⚠ 줄 하나가 가드에 걸리면 그 줄만 빠진다. 목록 전체를 버리지 않는다.
 */
export interface NavSession
{
    readonly id: string;
    readonly title: string;
    readonly projectId?: string;
    readonly instanceId?: string;
    readonly threadId?: string;
    readonly channel?: { readonly key: string; readonly day: string };
    readonly status?: string;
    readonly pinned: boolean;
    readonly updatedAt?: string;
}

export interface Named
{
    readonly id: string;
    readonly name: string;
}

/** 고용한 에이전트 한 줄. 하모니면 사이드바 맨 위 한 줄로 선다 */
export interface NavDeployment extends Named
{
    readonly harmony?: boolean;
}

export type Visibility = "public" | "private";

export interface NavTeam extends Named
{
    readonly visibility?: Visibility;
    /** 그 사람의 기본 프로젝트면 참이다(2026-11-20). 「홈」이 마지막에 연 프로젝트가 없을 때 간다 */
    readonly isDefault?: boolean;
    readonly createdBy?: string;
}

export interface NavProject extends Named
{
    readonly pinned: boolean;
    readonly teamIds: ReadonlyArray<string>;
    readonly createdAt?: string;
    readonly visibility?: Visibility;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const optionalString = (value: unknown): boolean => value === undefined || typeof value === "string";

const isChannelDay = (value: unknown): boolean => value === undefined || (isRecord(value) && typeof value.key === "string" && typeof value.day === "string");

const isSession = (value: unknown): value is NavSession =>
    isRecord(value) && typeof value.id === "string" && typeof value.title === "string" && typeof value.pinned === "boolean"
    && optionalString(value.projectId) && optionalString(value.instanceId) && optionalString(value.threadId) && optionalString(value.status) && optionalString(value.updatedAt)
    && isChannelDay(value.channel);

const isNamed = (value: unknown): value is Named => isRecord(value) && typeof value.id === "string" && typeof value.name === "string";

const isDeployment = (value: unknown): value is NavDeployment => isNamed(value) && isRecord(value) && (value.harmony === undefined || typeof value.harmony === "boolean");

const isVisibility = (value: unknown): boolean => value === undefined || value === "public" || value === "private";

const isTeam = (value: unknown): value is NavTeam => isNamed(value) && isRecord(value) && isVisibility(value.visibility);

const isProject = (value: unknown): value is NavProject =>
    isNamed(value) && isRecord(value) && typeof value.pinned === "boolean" && Array.isArray(value.teamIds) && value.teamIds.every((id) => typeof id === "string") && optionalString(value.createdAt)
    && isVisibility(value.visibility) && (value.isDefault === undefined || typeof value.isDefault === "boolean") && optionalString(value.createdBy);

export interface NavLists
{
    readonly sessions: ReadonlyArray<NavSession>;
    readonly projects: ReadonlyArray<NavProject>;
    readonly teams: ReadonlyArray<NavTeam>;
    readonly deployments: ReadonlyArray<NavDeployment>;
}

const listOf = <T,>(body: unknown, guard: (value: unknown) => value is T): ReadonlyArray<T> => (Array.isArray(body) ? body.filter(guard) : []);

/** 네 창구의 몸을 목록으로 접는다. 몸이 없거나 배열이 아니면 빈 목록이다 */
export const navListsOf = (bodies: { readonly sessions: unknown; readonly projects: unknown; readonly teams: unknown; readonly deployments: unknown }): NavLists => ({
    sessions: listOf(bodies.sessions, isSession),
    projects: listOf(bodies.projects, isProject),
    teams: listOf(bodies.teams, isTeam),
    deployments: listOf(bodies.deployments, isDeployment),
});

/** 세션 목록 창구(`GET /api/sessions`)의 몸에서 세션 줄을 거른다. 받는 이 없이 연 `/sessions` 가 마지막 프로젝트를 찾을 때 쓴다(`sessionsLanding`) */
export const navSessionsOf = (body: unknown): ReadonlyArray<NavSession> => listOf(body, isSession);

/** 프로젝트 목록 창구(`GET /api/projects`)의 몸에서 프로젝트 줄을 거른다. 받는 이 없이 연 `/sessions` 가 마지막 프로젝트를 찾을 때 쓴다(`sessionsLanding`) */
export const navProjectsOf = (body: unknown): ReadonlyArray<NavProject> => listOf(body, isProject);
