import { deployedAgents } from "./managedAgent";
import { paths } from "./paths";

/**
 * 사이드바의 순수 규칙. 맨 위 겹은 조직의 사이드바(Slack 의 채널 사이드바)이고, 루트 메뉴(에이전트 · 사용자 지정 · 앱 · 드라이브)를 누르면
 * 그 메뉴의 2차 사이드바(Claude Console · Vercel)로 들어간다
 * (`docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md`).
 *
 * ⚠ 어느 겹을 보일지는 주소가 정한다. 「←」로 맨 위 겹을 잠시 볼 수 있지만, 주소가 바뀌면 다시 주소의 겹으로 돌아간다.
 * ⚠ 프로젝트(`/projects/<번호>`)는 맨 위 겹이다. 팀은 2026-11-20 에 걷었다.
 * ⚠ 깃허브 · 기본 앱은 「사용자 지정」 겹(`/customize/…`)이다. 스킬 · 커넥터 · 조직 앱은 「앱」 겹(`/apps/…`)이다(2026-11-16).
 * ⚠ 에이전트 · 사용자 지정 · 앱은 아이콘 줄만 켜고 2차 사이드바가 없다(`drillsDown`). 에이전트는 API 로 호출하는 서비스가 아니라
 *    개요 · 세션 · 메모리 · 환경을 따로 볼 이유가 없어 겹을 걷었다(2026-11-11). 앱의 위 탭은 걷었고(2026-11-17),
 *    기본 앱은 사용자 지정의 탭이며 개발자 콘솔은 「앱」 제목 옆 `···` 의 「제출」이 간다.
 */
export type Root = "agents" | "customize" | "apps" | "drive";

export type Layer = "home" | Root;

/** 2차 사이드바로 들어가는 루트. 에이전트 · 사용자 지정 · 앱은 맨 위 겹을 그대로 두고 화면만 바꾼다(2026-11-11) */
export type DrillRoot = "drive";

/** 이 겹이 2차 사이드바를 갖는가. 아니면 사이드바는 맨 위 겹이다 */
export const drillsDown = (layer: Layer): layer is DrillRoot => layer === "drive";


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
    readonly kind: "project";
    readonly id: string;
}

/** 채널 화면의 주소에서 채널을 꺼낸다. 채널 화면이 아니면 `undefined` 다 */
export const channelOf = (pathname: string): ChannelRef | undefined =>
{
    const match = /^\/projects\/([^/]+)$/.exec(pathname);

    return match === null ? undefined : { kind: "project", id: decodeURIComponent(match[1]) };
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

export interface ProjectLite extends Named
{
    readonly pinned: boolean;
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
    /** 마지막으로 움직인 때(ISO). 프로젝트 카드의 차례를 정한다 */
    readonly updatedAt?: string;
}

/** 「다이렉트 메시지」에 설 고용한 에이전트. 하모니면 사이드바 맨 위 한 줄로 선다 */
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
    /** 이름 아래 한 줄. 비공개 프로젝트만 「비공개」이고 공개 프로젝트는 비운다(빈 줄은 그리지 않는다, 참여한 팀은 2026-11-20 에 걷었다) */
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
 * ⚠ 부제는 공개 범위다(참여한 팀은 2026-11-20 에 걷었다). 받은 프로젝트는 서버가 이미 호출한 사람이 볼 수 있는 것만 준다(12b).
 */
export const projectCards = (input: {
    readonly projects: ReadonlyArray<ProjectLite>;
    readonly sessions: ReadonlyArray<SessionLite>;
}): ReadonlyArray<ProjectCard> =>
{
    const cards = input.projects.map((project) =>
    {
        const own = input.sessions.filter((session) => session.projectId === project.id);
        const closed = project.visibility === "private";
        const latest = own.reduce((max, session) => (session.updatedAt !== undefined && session.updatedAt > max ? session.updatedAt : max), "");

        return {
            card: {
                id: project.id,
                name: project.name,
                pinned: project.pinned,
                closed,
                subtitle: closed ? "비공개" : "",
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
 * 「홈」(`/sessions`)이 갈 주소(2026-11-17, 2026-11-20 에 다시 정했다). 마지막에 연 프로젝트(`lastProject.ts` 의 쿠키)로 가고, 없으면 그 사람의 기본 프로젝트,
 * 그것도 없으면 프로젝트 목록이다. DM 과 첫 메시지 화면은 걷었다(세션은 프로젝트 안에서만 연다).
 *
 * ⚠ 프로젝트는 서버가 호출한 사람이 볼 수 있는 것만 준다. 목록에 없는 프로젝트로는 가지 않는다(다른 조직 · 빠진 비공개 프로젝트의 번호가 쿠키에 남은 때).
 * ⚠ 소유자는 남의 기본 프로젝트도 보므로 기본 프로젝트는 만든 사람(`me`)으로 고른다.
 */
export const homeLanding = (input: {
    readonly lastProjectId?: string;
    readonly me?: string;
    readonly projects: ReadonlyArray<{ readonly id: string; readonly isDefault?: boolean; readonly createdBy?: string }>;
}): string =>
{
    const last = input.lastProjectId === undefined ? undefined : input.projects.find((project) => project.id === input.lastProjectId);
    const project = last ?? input.projects.find((project) => project.isDefault === true && input.me !== undefined && project.createdBy === input.me);

    return project === undefined ? paths.projects() : paths.project(project.id);
};

/** 드라이브 겹의 공간 묶음 하나. 줄은 그 공간의 이름과 주소다 */
export interface DriveSection
{
    readonly kind: "project" | "agent";
    readonly label: string;
    readonly spaces: ReadonlyArray<{ readonly id: string; readonly label: string; readonly href: string }>;
}

/**
 * 드라이브 겹의 공간 묶음(2026-11-20). 드라이브의 공간은 프로젝트와 에이전트 둘이다: 프로젝트마다의 「프로젝트 공간」과 고용한 에이전트마다의 「에이전트 공간」.
 * 공용 공간은 겹의 메뉴(`navigation.drive`)에 서고, 팀 공간은 팀과 함께 걷었다. 하모니에게는 에이전트 공간이 없어 빠진다(`deployedAgents`, 2026-11-19).
 *
 * ⚠ 빈 묶음도 돌려준다. 그릴지는 화면이 정한다.
 */
export const driveSections = (input: {
    readonly projects: ReadonlyArray<{ readonly id: string; readonly name: string }>;
    readonly deployments: ReadonlyArray<{ readonly id: string; readonly name: string; readonly harmony?: boolean }>;
}): ReadonlyArray<DriveSection> => [
    {
        kind: "project",
        label: "프로젝트 공간",
        spaces: input.projects.map((project) => ({ id: project.id, label: project.name, href: paths.driveSpace({ kind: "project", projectId: project.id }) })),
    },
    {
        kind: "agent",
        label: "에이전트 공간",
        spaces: deployedAgents(input.deployments).map((deployment) => ({ id: deployment.id, label: deployment.name, href: paths.driveSpace({ kind: "agent", instanceId: deployment.id }) })),
    },
];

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
