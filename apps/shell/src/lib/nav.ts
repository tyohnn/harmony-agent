import { paths } from "./paths";

/**
 * 사이드바의 순수 규칙. 맨 위 겹은 조직의 사이드바(Slack 의 채널 사이드바)이고, 루트 메뉴(에이전트 · 사용자 지정 · 앱 · 드라이브)를 누르면
 * 그 메뉴의 2차 사이드바(Claude Console · Vercel)로 들어간다
 * (`docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md`).
 *
 * ⚠ 어느 겹을 보일지는 주소가 정한다. 「←」로 맨 위 겹을 잠시 볼 수 있지만, 주소가 바뀌면 다시 주소의 겹으로 돌아간다.
 * ⚠ 팀 채널(`/teams/<번호>`)과 프로젝트 채널(`/projects/<번호>`)은 맨 위 겹이다. 팀은 루트 메뉴가 아니다.
 * ⚠ 스킬 · 커넥터 · 팀 템플릿은 「사용자 지정」 겹(`/customize/…`)이다.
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
    /** 마지막으로 움직인 때(ISO). 프로젝트 카드의 차례를 정한다 */
    readonly updatedAt?: string;
}

/** 「다이렉트 메시지」에 설 배포. 하모니면 사이드바 맨 위 한 줄로 선다 */
export interface DeploymentLite extends Named
{
    readonly harmony?: boolean;
}

/** 사이드바 프로젝트 카드의 색 갈래 수. 카드는 이 가운데 하나(`tone`)를 쓰고, 색 값은 화면이 시스템의 신호색으로 고른다 */
export const PROJECT_TONES = 5;

/** 사이드바의 프로젝트 카드 한 장(2026-11-17). 사이드바에는 프로젝트만 선다 */
export interface ProjectCard extends Named
{
    readonly pinned: boolean;
    /** 비공개 프로젝트다(12b). 구성원만 본다 */
    readonly closed: boolean;
    /** 이름 아래 한 줄. 참여한 팀의 이름이고, 팀이 없으면 공개 범위다 */
    readonly subtitle: string;
    /** 그 프로젝트의 세션 가운데 답을 기다리는 것 · 실행 중인 것(시작하는 중 포함) · 모든 것의 수 */
    readonly waiting: number;
    readonly running: number;
    readonly sessions: number;
    /** 카드 타일의 색 갈래(0 ~ PROJECT_TONES - 1). 번호로 정해져 같은 프로젝트는 늘 같은 색이다 */
    readonly tone: number;
}

const byName = (left: Named, right: Named): number => left.name.localeCompare(right.name, "ko");

const toneOf = (id: string): number => [...id].reduce((sum, char) => (sum * 31 + (char.codePointAt(0) ?? 0)) % 9973, 7) % PROJECT_TONES;

const RUNNING = new Set(["running", "starting"]);

/**
 * 사이드바의 프로젝트 카드(2026-11-17). 다이렉트 메시지 · 팀 묶음은 걷었고 사이드바에는 프로젝트만 카드로 선다.
 * 고정한 것이 먼저, 그다음 그 프로젝트 세션이 가장 최근에 움직인 차례, 세션이 없으면 이름 차례다.
 *
 * ⚠ 수는 그 프로젝트의 세션(`projectId`)만 센다. DM 과 프로젝트 없는 세션은 어느 카드에도 들지 않는다.
 * ⚠ 이름을 찾지 못한 팀(삭제한 팀)은 부제에서 뺀다. 받은 프로젝트는 서버가 이미 호출한 사람이 볼 수 있는 것만 준다(12b).
 */
export const projectCards = (input: {
    readonly teams: ReadonlyArray<TeamLite>;
    readonly projects: ReadonlyArray<ProjectLite>;
    readonly sessions: ReadonlyArray<SessionLite>;
}): ReadonlyArray<ProjectCard> =>
{
    const teamName = new Map(input.teams.map((team) => [team.id, team.name]));
    const cards = input.projects.map((project) =>
    {
        const own = input.sessions.filter((session) => session.projectId === project.id);
        const teams = project.teamIds.flatMap((id) => teamName.get(id) ?? []).sort((left, right) => left.localeCompare(right, "ko"));
        const closed = project.visibility === "private";
        const latest = own.reduce((max, session) => (session.updatedAt !== undefined && session.updatedAt > max ? session.updatedAt : max), "");

        return {
            card: {
                id: project.id,
                name: project.name,
                pinned: project.pinned,
                closed,
                subtitle: teams.length > 0 ? teams.join(" · ") : (closed ? "비공개" : "공개"),
                waiting: own.filter((session) => session.status === "waiting").length,
                running: own.filter((session) => session.status !== undefined && RUNNING.has(session.status)).length,
                sessions: own.length,
                tone: toneOf(project.id),
            },
            latest,
        };
    });

    return cards
        .sort((left, right) => Number(right.card.pinned) - Number(left.card.pinned) || right.latest.localeCompare(left.latest) || byName(left.card, right.card))
        .map(({ card }) => card);
};

/**
 * 받는 이 없이 연 `/sessions`(아이콘 줄의 「홈」)가 갈 주소. 세션이 가장 최근에 움직인 프로젝트로 가고, 세션이 있는 프로젝트가 없으면 목록의 첫 프로젝트다(2026-11-17).
 * 프로젝트가 하나도 없을 때만 하모니와의 DM 세션, 없으면 하모니에게 첫 메시지를 보낼 화면(`?instance=`)이다(2026-11-10).
 * 주소가 이미 받는 이(`?instance=`)를 가리키면 `undefined` 로, 그 화면에 그대로 둔다.
 * 검색 창의 「작성」이 적던 글을 들고 왔으면(`drafting`) 하모니에게 첫 메시지를 보낼 화면으로 보낸다. 그 글은 첫 메시지 화면의 입력칸만 받는다(`lib/draft.ts`).
 *
 * ⚠ 프로젝트는 서버가 호출한 사람이 볼 수 있는 것만 준다. 목록에 없는 프로젝트의 세션으로는 가지 않는다.
 * ⚠ DM 은 그 배포와 나의 DM 세션(`dm`)만 본다. 세션은 새것이 앞인 차례로 받으므로 겹친 DM 이 있으면 가장 최근 것이다.
 */
export const sessionsLanding = (
    instance: string | null,
    input: { readonly deployments: ReadonlyArray<DeploymentLite>; readonly sessions: ReadonlyArray<SessionLite>; readonly projects?: ReadonlyArray<{ readonly id: string }> },
    options: { readonly drafting?: boolean } = {},
): string | undefined =>
{
    if (instance !== null && instance !== "")
    {
        return undefined;
    }

    const harmony = input.deployments.find((deployment) => deployment.harmony === true);

    if (options.drafting === true)
    {
        return harmony === undefined ? undefined : paths.sessionsAs(harmony.id);
    }

    const known = new Set((input.projects ?? []).map((project) => project.id));
    const latest = input.sessions
        .filter((session) => session.projectId !== undefined && known.has(session.projectId))
        .reduce<SessionLite | undefined>((best, session) => (best === undefined || (session.updatedAt ?? "") > (best.updatedAt ?? "") ? session : best), undefined);
    const project = latest?.projectId ?? input.projects?.[0]?.id;

    if (project !== undefined)
    {
        return paths.project(project);
    }

    if (harmony === undefined)
    {
        return undefined;
    }

    const dm = input.sessions.find((session) => session.dm === true && session.instanceId === harmony.id);

    return dm === undefined ? paths.sessionsAs(harmony.id) : paths.session(dm.id);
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
