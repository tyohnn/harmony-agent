/**
 * 사이드바의 순수 규칙. 맨 위 겹은 조직의 사이드바(Slack 의 채널 사이드바)이고, 루트 메뉴(에이전트 · 팀 · 앱 · 스킬 · 드라이브)를 누르면
 * 그 메뉴의 2차 사이드바(Claude Console · Vercel)로 들어간다
 * (`docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md`).
 *
 * ⚠ 어느 겹을 보일지는 주소가 정한다. 「←」로 맨 위 겹을 잠시 볼 수 있지만, 주소가 바뀌면 다시 주소의 겹으로 돌아간다.
 * ⚠ 팀 채널(`/teams/<번호>`)과 프로젝트 채널(`/projects/<번호>`)은 맨 위 겹이다. 팀 목록 · 팀 설정 · 템플릿만 「팀」 겹이다.
 * ⚠ `/teams/templates` 는 팀 채널이 아니다. 템플릿 목록이 팀 번호의 자리를 쓰므로 채널을 읽을 때 뺀다.
 */
export type Root = "agents" | "teams" | "apps" | "skills" | "drive";

export type Layer = "home" | Root;

export const layerOf = (pathname: string): Layer =>
{
    if (/^\/agents(\/|$)/.test(pathname))
    {
        return "agents";
    }

    if (/^\/teams(\/[^/]+\/settings)?\/?$/.test(pathname) || /^\/teams\/templates(\/|$)/.test(pathname))
    {
        return "teams";
    }

    if (/^\/apps(\/|$)/.test(pathname))
    {
        return "apps";
    }

    if (/^\/skills(\/|$)/.test(pathname))
    {
        return "skills";
    }

    return /^\/drive(\/|$)/.test(pathname) ? "drive" : "home";
};

export interface ChannelRef
{
    readonly kind: "team" | "project";
    readonly id: string;
}

/** 채널 화면의 주소에서 채널을 꺼낸다. 채널 화면이 아니면 `undefined` 다 */
export const channelOf = (pathname: string): ChannelRef | undefined =>
{
    const match = /^\/(teams|projects)\/([^/]+)$/.exec(pathname);

    return match === null || pathname === "/teams/templates" ? undefined : { kind: match[1] === "teams" ? "team" : "project", id: decodeURIComponent(match[2]) };
};

/** 메뉴 가운데 지금 주소의 것. 여럿이 맞으면 주소가 가장 긴 것이다(`/agents/new` 는 「에이전트」가 아니라 「만들기」) */
export const activeHref = (items: ReadonlyArray<{ readonly href: string; readonly exact?: boolean }>, pathname: string): string | undefined =>
    items
        .filter((item) => pathname === item.href || (item.exact !== true && pathname.startsWith(`${item.href}/`)))
        .sort((left, right) => right.href.length - left.href.length)[0]?.href;

interface Named
{
    readonly id: string;
    readonly name: string;
}

/** 채널의 공개 여부(12b). 비공개 채널은 구성원만 보고 🔒 로 선다. 칸이 없으면 공개다 */
export type Visibility = "public" | "private";

export interface TeamLite extends Named
{
    readonly visibility?: Visibility;
}

export interface ProjectLite extends Named
{
    readonly pinned: boolean;
    readonly teamIds: ReadonlyArray<string>;
    readonly visibility?: Visibility;
}

export interface SessionLite
{
    readonly id: string;
    readonly title: string;
    readonly projectId?: string;
    readonly instanceId?: string;
    /** 채널 스레드의 세션이면 그 스레드의 뿌리 메시지 */
    readonly threadId?: string;
    /** 코디네이터의 채널 세션이면 그 채널과 날짜. 채널 화면의 머리에서 연다 */
    readonly channel?: { readonly key: string; readonly day: string };
    readonly status?: string;
}

/** 「채널」 묶음의 한 줄. 프로젝트 하나이고, 참여한 팀을 배지로 보인다 */
export interface ChannelRow extends Named
{
    readonly pinned: boolean;
    /** 비공개 채널이다(12b). 구성원만 보고 🔒 로 선다 */
    readonly closed: boolean;
    readonly teams: ReadonlyArray<Named>;
}

/** 「다이렉트 메시지」의 에이전트 한 줄. 그 배포와 마지막으로 나눈 세션이 있으면 그 세션으로 간다 */
export interface DirectRow extends Named
{
    readonly lastSessionId?: string;
    /** 그 배포의 세션 가운데 승인을 기다리는 것이 있다 */
    readonly waiting: boolean;
}

/** 「팀」 묶음의 한 줄. 비공개 팀은 🔒 를 단다 */
export interface TeamRow extends Named
{
    readonly closed: boolean;
}

export interface SidebarSections
{
    readonly teams: ReadonlyArray<TeamRow>;
    readonly channels: ReadonlyArray<ChannelRow>;
    readonly directs: ReadonlyArray<DirectRow>;
    readonly recent: ReadonlyArray<SessionLite>;
}

const byName = (left: Named, right: Named): number => left.name.localeCompare(right.name, "ko");

/**
 * 맨 위 겹의 세 묶음. 「팀」은 팀마다 채널 하나, 「채널」은 프로젝트(고정한 것이 먼저, 그다음 이름 차례), 「다이렉트 메시지」는
 * 배포마다 한 줄이고, 배포 없이 연 세션은 그 아래 「최근 세션」에 모은다.
 *
 * ⚠ 세션은 새것이 앞인 차례로 받는다(`/api/sessions`). 그래서 배포마다 처음 만나는 세션이 그 배포의 마지막 세션이다.
 * ⚠ 채널의 스레드(프로젝트의 세션 · 뿌리 메시지가 있는 세션)와 코디네이터의 채널 세션은 그 채널의 것이라 DM 에도 최근 세션에도
 *    서지 않는다. 채널 세션은 채널 화면의 머리에서 연다.
 * ⚠ 이름을 찾지 못한 팀(지운 팀)은 배지에서 뺀다.
 * ⚠ 받은 팀 · 프로젝트는 서버가 이미 부른 사람이 볼 수 있는 것만 준다(12b). 비공개 채널은 🔒 로 선다(`closed`).
 */
export const sidebarSections = (input: {
    readonly teams: ReadonlyArray<TeamLite>;
    readonly projects: ReadonlyArray<ProjectLite>;
    readonly deployments: ReadonlyArray<Named>;
    readonly sessions: ReadonlyArray<SessionLite>;
}): SidebarSections =>
{
    const teamName = new Map(input.teams.map((team) => [team.id, team.name]));
    const loose = input.sessions.filter((session) => session.projectId === undefined && session.threadId === undefined && session.channel === undefined);

    return {
        teams: [...input.teams].sort(byName).map((team) => ({ id: team.id, name: team.name, closed: team.visibility === "private" })),
        channels: input.projects
            .map((project) => ({
                id: project.id,
                name: project.name,
                pinned: project.pinned,
                closed: project.visibility === "private",
                teams: project.teamIds.flatMap((id) =>
                {
                    const name = teamName.get(id);

                    return name === undefined ? [] : [{ id, name }];
                }),
            }))
            .sort((left, right) => Number(right.pinned) - Number(left.pinned) || byName(left, right)),
        directs: [...input.deployments].sort(byName).map((deployment) =>
        {
            const mine = loose.filter((session) => session.instanceId === deployment.id);
            const last = mine[0];

            return {
                id: deployment.id,
                name: deployment.name,
                ...(last === undefined ? {} : { lastSessionId: last.id }),
                waiting: mine.some((session) => session.status === "waiting"),
            };
        }),
        recent: loose.filter((session) => session.instanceId === undefined),
    };
};

/** 조직 레일의 배지. 승인을 기다리는 세션의 수다(스레드도 센다) */
export const waitingCount = (sessions: ReadonlyArray<{ readonly status?: string }>): number => sessions.filter((session) => session.status === "waiting").length;
