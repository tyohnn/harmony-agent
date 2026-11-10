import { paths } from "./paths";

/**
 * 사이드바가 그리는 목록 넷(세션 · 프로젝트 · 팀 · 배포)의 모양과 읽기. 셸이 서버에서 첫 값을 읽고(`loadShell`), 주소가 바뀌면 브라우저가
 * 같은 창구를 다시 읽는다. 두 길이 같은 가드를 지나 같은 모양이 된다.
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
    /** 부른 사람과 그 배포의 DM 세션이다(2026-11-08) */
    readonly dm?: boolean;
    readonly status?: string;
    readonly pinned: boolean;
    readonly updatedAt?: string;
}

export interface Named
{
    readonly id: string;
    readonly name: string;
}

/** 배포 한 줄. 하모니면 사이드바 맨 위 한 줄로 선다 */
export interface NavDeployment extends Named
{
    readonly harmony?: boolean;
}

export type Visibility = "public" | "private";

export interface NavTeam extends Named
{
    readonly visibility?: Visibility;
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
    && isChannelDay(value.channel) && (value.dm === undefined || typeof value.dm === "boolean");

const isNamed = (value: unknown): value is Named => isRecord(value) && typeof value.id === "string" && typeof value.name === "string";

const isDeployment = (value: unknown): value is NavDeployment => isNamed(value) && isRecord(value) && (value.harmony === undefined || typeof value.harmony === "boolean");

const isVisibility = (value: unknown): boolean => value === undefined || value === "public" || value === "private";

const isTeam = (value: unknown): value is NavTeam => isNamed(value) && isRecord(value) && isVisibility(value.visibility);

const isProject = (value: unknown): value is NavProject =>
    isNamed(value) && isRecord(value) && typeof value.pinned === "boolean" && Array.isArray(value.teamIds) && value.teamIds.every((id) => typeof id === "string") && optionalString(value.createdAt)
    && isVisibility(value.visibility);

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

const readBody = async (url: string): Promise<unknown> =>
{
    try
    {
        return await (await fetch(url)).json();
    }
    catch
    {
        return undefined;
    }
};

/** 브라우저에서 네 창구를 함께 읽는다 */
export const fetchNavLists = async (): Promise<NavLists> =>
{
    const [sessions, projects, teams, deployments] = await Promise.all([
        readBody(paths.sessionsApi()),
        readBody(paths.projectsApi()),
        readBody(paths.teamsApi()),
        readBody(paths.instancesApi()),
    ]);

    return navListsOf({ sessions, projects, teams, deployments });
};

/** 브라우저에서 세션 목록만 읽는다. 받는 이 없이 연 `/sessions` 가 하모니와의 DM 을 찾을 때 쓴다(`sessionsLanding`) */
export const fetchNavSessions = async (): Promise<ReadonlyArray<NavSession>> => listOf(await readBody(paths.sessionsApi()), isSession);
