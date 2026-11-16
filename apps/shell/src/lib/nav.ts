import { paths } from "./paths";

/**
 * 사이드바의 순수 규칙. 맨 위 겹은 조직의 사이드바(Slack 의 채널 사이드바)이고, 루트 메뉴(에이전트 · 사용자 지정 · 앱 · 드라이브)를 누르면
 * 그 메뉴의 2차 사이드바(Claude Console · Vercel)로 들어간다
 * (`docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md`).
 *
 * ⚠ 어느 겹을 보일지는 주소가 정한다. 「←」로 맨 위 겹을 잠시 볼 수 있지만, 주소가 바뀌면 다시 주소의 겹으로 돌아간다.
 * ⚠ 팀 채널(`/teams/<번호>`)과 프로젝트 채널(`/projects/<번호>`)은 맨 위 겹이다. 팀은 루트 메뉴가 아니다.
 * ⚠ 깃허브 · 팀 템플릿은 「사용자 지정」 겹(`/customize/…`)이다. 스킬 · 커넥터 · 조직 앱은 「앱」 겹(`/apps/…`)이다(2026-11-16).
 * ⚠ 에이전트 · 사용자 지정 · 앱은 아이콘 줄만 켜고 2차 사이드바가 없다(`drillsDown`). 에이전트는 API 로 호출하는 서비스가 아니라
 *    개요 · 세션 · 메모리 · 환경을 따로 볼 이유가 없어 겹을 걷었다(2026-11-11). 앱의 하위 메뉴(기본 앱 · 개발자 콘솔)는 화면 위의
 *    탭(`AppsTabs`)이 맡는다(2026-11-11).
 */
export type Root = "agents" | "customize" | "apps" | "drive";

export type Layer = "home" | Root;

/** 2차 사이드바로 들어가는 루트. 에이전트 · 사용자 지정 · 앱은 맨 위 겹을 그대로 두고 화면만 바꾼다(2026-11-11) */
export type DrillRoot = "drive";

/** 이 겹이 2차 사이드바를 갖는가. 아니면 사이드바는 맨 위 겹이다 */
export const drillsDown = (layer: Layer): layer is DrillRoot => layer === "drive";

/** 앱 화면의 위 탭(`AppsTabs`) 가운데 지금 주소의 것. `/apps/defaults` 아래면 기본 앱이고, 나머지 앱 주소(스토어의 앱 하나 · 열기)는 앱이다 */
export const appsTabOf = (pathname: string): "apps" | "defaults" | undefined =>
{
    if (/^\/apps\/defaults(\/|$)/.test(pathname))
    {
        return "defaults";
    }

    return /^\/apps(\/|$)/.test(pathname) ? "apps" : undefined;
};

export const layerOf = (pathname: string): Layer =>
{
    if (/^\/agents(\/|$)/.test(pathname))
    {
        return "agents";
    }

    if (/^\/customize(\/|$)/.test(pathname))
    {
        return "customize";
    }

    if (/^\/apps(\/|$)/.test(pathname))
    {
        return "apps";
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

    return match === null ? undefined : { kind: match[1] === "teams" ? "team" : "project", id: decodeURIComponent(match[2]) };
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
    /** 호출한 사람과 그 배포의 DM 세션이다(2026-11-08). (배포, 사람)마다 하나이고, 서버는 호출한 사람이 연 DM 에만 단다 */
    readonly dm?: boolean;
    readonly status?: string;
}

/** 「다이렉트 메시지」에 설 배포. 하모니면 사이드바 맨 위 한 줄로 선다 */
export interface DeploymentLite extends Named
{
    readonly harmony?: boolean;
}

/** 「채널」 패키지의 한 줄. 프로젝트 하나이고, 참여한 팀을 배지로 보인다 */
export interface ChannelRow extends Named
{
    readonly pinned: boolean;
    /** 비공개 채널이다(12b). 구성원만 보고 🔒 로 선다 */
    readonly closed: boolean;
    readonly teams: ReadonlyArray<Named>;
}

/** 「다이렉트 메시지」의 에이전트 한 줄. 그 배포와 나의 DM 세션이 있으면 그 세션으로 가고, 없으면 그 배포에게 첫 메시지를 보낼 화면으로 간다 */
export interface DirectRow extends Named
{
    readonly dmSessionId?: string;
    /** 그 DM 세션이 승인을 기다린다 */
    readonly waiting: boolean;
    /** 그 DM 세션의 턴이 실행된다. 하모니 줄의 얼굴이 생각하는 얼굴이 된다 */
    readonly busy: boolean;
}

/** 「팀」 패키지의 한 줄. 비공개 팀은 🔒 를 단다 */
export interface TeamRow extends Named
{
    readonly closed: boolean;
}

export interface SidebarSections
{
    readonly teams: ReadonlyArray<TeamRow>;
    readonly channels: ReadonlyArray<ChannelRow>;
    /** 사이드바 맨 위 한 줄. 하모니와의 DM 이다(2026-11-10). 하모니가 목록에 없으면 없다 */
    readonly harmony?: DirectRow;
    readonly directs: ReadonlyArray<DirectRow>;
}

const byName = (left: Named, right: Named): number => left.name.localeCompare(right.name, "ko");

/**
 * 맨 위 겹의 세 묶음과 맨 위 한 줄. 「팀」은 팀마다 채널 하나, 「채널」은 프로젝트(고정한 것이 먼저, 그다음 이름 차례), 「다이렉트 메시지」는
 * 하모니를 뺀 배포마다 한 줄이다(2026-11-08). 하모니와의 DM 은 묶음 밖의 사이드바 맨 위 한 줄(`harmony`)이다(2026-11-10).
 *
 * ⚠ **DM 은 (배포, 사람)마다 대화 하나다.** 줄은 그 배포와 나의 DM 세션(`dm`)으로만 간다. DM 전에 그 배포와 연 세션 · 채널의 스레드 ·
 *    코디네이터의 채널 세션으로는 가지 않는다. 세션은 새것이 앞인 차례로 받으므로 겹친 DM 이 있으면 가장 최근 것이다.
 * ⚠ 「최근 세션」 묶음은 2026-11-08 에 걷었다. 배포 없이 연 세션은 사이드바에 서지 않고 세션 찾기(⌘K)로 찾는다.
 * ⚠ 이름을 찾지 못한 팀(삭제한 팀)은 배지에서 뺀다.
 * ⚠ 받은 팀 · 프로젝트는 서버가 이미 호출한 사람이 볼 수 있는 것만 준다(12b). 비공개 채널은 🔒 로 선다(`closed`).
 */
export const sidebarSections = (input: {
    readonly teams: ReadonlyArray<TeamLite>;
    readonly projects: ReadonlyArray<ProjectLite>;
    readonly deployments: ReadonlyArray<DeploymentLite>;
    readonly sessions: ReadonlyArray<SessionLite>;
}): SidebarSections =>
{
    const teamName = new Map(input.teams.map((team) => [team.id, team.name]));
    const rowOf = (deployment: DeploymentLite): DirectRow =>
    {
        const dm = input.sessions.find((session) => session.dm === true && session.instanceId === deployment.id);

        return { id: deployment.id, name: deployment.name, ...(dm === undefined ? {} : { dmSessionId: dm.id }), waiting: dm?.status === "waiting", busy: dm?.status === "running" || dm?.status === "starting" };
    };
    const harmony = input.deployments.find((deployment) => deployment.harmony === true);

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
        ...(harmony === undefined ? {} : { harmony: rowOf(harmony) }),
        directs: input.deployments.filter((deployment) => deployment.harmony !== true).sort(byName).map(rowOf),
    };
};

/**
 * 받는 이 없이 연 `/sessions` 가 갈 주소(2026-11-10). 하모니와의 DM 세션이 있으면 그 세션, 없으면 하모니에게 첫 메시지를 보낼 화면(`?instance=`)이다.
 * 주소가 이미 받는 이(`?instance=`)를 가리키거나 하모니가 목록에 없으면 `undefined` 로, 그 화면에 그대로 둔다.
 * 검색 창의 「작성」이 적던 글을 들고 왔으면(`drafting`) DM 세션이 있어도 첫 메시지 화면으로 보낸다. 그 글은 첫 메시지 화면의 입력칸만 받는다(`lib/draft.ts`).
 *
 * ⚠ DM 은 사이드바 줄과 같은 규칙으로 찾는다(`sidebarSections` 의 `harmony`). DM 전에 하모니와 연 세션 · 채널 세션으로는 가지 않는다.
 */
export const sessionsLanding = (
    instance: string | null,
    input: { readonly deployments: ReadonlyArray<DeploymentLite>; readonly sessions: ReadonlyArray<SessionLite> },
    options: { readonly drafting?: boolean } = {},
): string | undefined =>
{
    if (instance !== null && instance !== "")
    {
        return undefined;
    }

    const harmony = sidebarSections({ teams: [], projects: [], ...input }).harmony;

    if (harmony === undefined)
    {
        return undefined;
    }

    return harmony.dmSessionId === undefined || options.drafting === true ? paths.sessionsAs(harmony.id) : paths.session(harmony.dmSessionId);
};

/** 승인을 기다리는 세션의 수(스레드도 센다). 「내 활동」 배지의 한 몫이다 */
export const waitingCount = (sessions: ReadonlyArray<{ readonly status?: string }>): number => sessions.filter((session) => session.status === "waiting").length;

/**
 * 「내 활동」의 배지와 읽어 주는 이름. 배지는 승인을 기다리는 요청과 읽지 않은 알림(멘션 · 앱의 알림 · 보고)을 더한 수이고(2026-11-09),
 * 이름은 둘을 나눠 적는다. 둘 다 없으면 배지도 이름의 덧말도 없다.
 */
export const activityBadge = (label: string, waiting: number, unread: number): { readonly count: number; readonly label: string } =>
{
    const parts = [
        ...(waiting === 0 ? [] : [`승인을 기다리는 요청 ${waiting}개`]),
        ...(unread === 0 ? [] : [`읽지 않은 알림 ${unread}개`]),
    ];

    return { count: waiting + unread, label: parts.length === 0 ? label : `${label}, ${parts.join(", ")}` };
};
