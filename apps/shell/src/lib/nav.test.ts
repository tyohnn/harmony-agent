import { describe, expect, it } from "vitest";

import { activeHref, activityBadge, appsTabOf, channelOf, drillsDown, layerOf, PROJECT_TONES, projectCards, sessionsLanding, waitingCount } from "./nav";

describe("사이드바의 겹", () =>
{
    it("에이전트 · 앱 · 드라이브 아래의 주소는 그 루트 메뉴의 겹이다", () =>
    {
        expect(["/agents", "/agents/abc", "/agents/abc/deploy", "/agents/deployments/d-1"].map(layerOf)).toEqual(["agents", "agents", "agents", "agents"]);
        expect(["/apps", "/apps/defaults", "/apps/notion", "/drive"].map(layerOf)).toEqual(["apps", "apps", "apps", "drive"]);
    });

    it("드라이브만 2차 사이드바로 들어가고, 에이전트 · 사용자 지정 · 앱은 맨 위 겹을 그대로 둔다", () =>
    {
        expect((["home", "agents", "customize", "apps", "drive"] as const).map(drillsDown)).toEqual([false, false, false, false, true]);
    });

    it("앱 화면의 위 탭은 기본 앱 아래면 기본 앱이고, 다른 앱 주소는 앱이다", () =>
    {
        expect(["/apps", "/apps/notion", "/apps/open/x", "/apps/defaults", "/apps/defaultsx", "/drive"].map(appsTabOf)).toEqual(["apps", "apps", "apps", "defaults", "apps", undefined]);
    });

    it("스킬 · 커넥터 · 팀 템플릿은 사용자 지정 겹이고, 상세와 넣기도 그렇다", () =>
    {
        expect(["/customize/skills", "/customize/skills/sk-1", "/customize/connectors", "/customize/connectors/notion", "/customize/templates", "/customize/templates/tp-1", "/customize/templates/tp-1/inject"].map(layerOf))
            .toEqual(Array.from({ length: 7 }, () => "customize"));
        expect(layerOf("/customizex")).toBe("home");
    });

    it("옛 스킬 · 팀 주소는 겹이 없다. 팀 채널은 맨 위 겹이다", () =>
    {
        expect(["/skills", "/teams", "/teams/t-1/settings", "/teams/t-1"].map(layerOf)).toEqual(["home", "home", "home", "home"]);
    });

    it("세션 · 프로젝트 채널은 맨 위 겹이고, 이름이 겹으로 시작하기만 하는 주소도 그렇다", () =>
    {
        expect(["/sessions", "/sessions/s-1", "/projects/p-1", "/agentsx", "/drivex"].map(layerOf)).toEqual(["home", "home", "home", "home", "home"]);
    });
});

describe("채널의 주소", () =>
{
    it("팀 화면은 팀 채널, 프로젝트 화면은 프로젝트 채널이다", () =>
    {
        expect(channelOf("/teams/t-1")).toEqual({ kind: "team", id: "t-1" });
        expect(channelOf("/projects/p%201")).toEqual({ kind: "project", id: "p 1" });
    });

    it("목록 화면과 더 깊은 주소는 채널이 아니다", () =>
    {
        expect(channelOf("/teams")).toBeUndefined();
        expect(channelOf("/teams/t-1/settings")).toBeUndefined();
        expect(channelOf("/sessions/s-1")).toBeUndefined();
    });
});

describe("사이드바의 프로젝트 카드", () =>
{
    const teams = [{ id: "t-2", name: "콘텐츠" }, { id: "t-1", name: "디자인" }];
    const projects = [
        { id: "p-2", name: "나중 캠페인", pinned: false, teamIds: ["t-1", "t-2"], visibility: "private" as const },
        { id: "p-1", name: "가을 캠페인", pinned: false, teamIds: ["t-2", "t-gone"], visibility: "public" as const },
        { id: "p-3", name: "옛 프로젝트", pinned: true, teamIds: [] },
        { id: "p-4", name: "고요한 프로젝트", pinned: false, teamIds: [] },
    ];
    const sessions = [
        { id: "s-9", title: "가을 스레드", projectId: "p-1", status: "running", updatedAt: "2026-11-17T09:00:00Z" },
        { id: "s-8", title: "가을 질문", projectId: "p-1", status: "waiting", updatedAt: "2026-11-16T09:00:00Z" },
        { id: "s-7", title: "가을 끝난 것", projectId: "p-1", status: "finished", updatedAt: "2026-11-10T09:00:00Z" },
        { id: "s-6", title: "나중 스레드", projectId: "p-2", status: "starting", updatedAt: "2026-11-12T09:00:00Z" },
        { id: "s-5", title: "하모니 DM", instanceId: "d-h", dm: true, status: "waiting", updatedAt: "2026-11-17T10:00:00Z" },
        { id: "s-4", title: "혼자 연 세션", status: "running" },
    ];
    const cards = projectCards({ teams, projects, sessions });

    it("사이드바에는 프로젝트 카드만 서고, 고정한 것이 먼저, 그다음 세션이 가장 최근에 움직인 차례, 세션이 없으면 이름 차례다", () =>
    {
        expect(cards.map((card) => card.name)).toEqual(["옛 프로젝트", "가을 캠페인", "나중 캠페인", "고요한 프로젝트"]);
    });

    it("카드는 그 프로젝트 세션만 센다: 답을 기다리는 수 · 실행 중인 수(시작하는 중 포함) · 모든 세션 수. DM 과 프로젝트 없는 세션은 세지 않는다", () =>
    {
        const byId = new Map(cards.map((card) => [card.id, card]));

        expect(byId.get("p-1")).toMatchObject({ waiting: 1, running: 1, sessions: 3 });
        expect(byId.get("p-2")).toMatchObject({ waiting: 0, running: 1, sessions: 1 });
        expect(byId.get("p-3")).toMatchObject({ waiting: 0, running: 0, sessions: 0 });
    });

    it("부제는 참여한 팀의 이름이고 삭제한 팀은 빠진다. 팀이 없으면 공개 범위이고, 공개 여부가 없는 옛 프로젝트는 공개다", () =>
    {
        expect(cards.map((card) => [card.id, card.subtitle, card.closed])).toEqual([
            ["p-3", "공개", false],
            ["p-1", "콘텐츠", false],
            ["p-2", "디자인 · 콘텐츠", true],
            ["p-4", "공개", false],
        ]);
    });

    it("카드의 색은 프로젝트 번호로 정해져 같은 프로젝트는 늘 같은 색이고, 다섯 가지 안에 있다", () =>
    {
        const again = projectCards({ teams, projects: [...projects].reverse(), sessions });

        expect(cards.map((card) => card.tone)).toEqual(cards.map((card) => again.find((other) => other.id === card.id)?.tone));
        expect(cards.every((card) => Number.isInteger(card.tone) && card.tone >= 0 && card.tone < PROJECT_TONES)).toBe(true);
    });

    it("승인을 기다리는 세션의 수를 센다", () =>
    {
        expect(waitingCount(sessions)).toBe(2);
    });
});

describe("받는 이 없이 연 /sessions", () =>
{
    const deployments = [{ id: "d-1", name: "카피라이터" }, { id: "d-h", name: "하모니", harmony: true }];

    it("받는 이 없이 연 /sessions(아이콘 줄의 「홈」)는 세션이 가장 최근에 움직인 프로젝트로 간다. 세션이 있는 프로젝트가 없으면 목록의 첫 프로젝트다", () =>
    {
        const projects = [{ id: "p-1" }, { id: "p-2" }, { id: "p-gone" }];
        const sessions = [
            { id: "s-1", title: "가", projectId: "p-1", updatedAt: "2026-11-17T01:00:00Z" },
            { id: "s-2", title: "나", projectId: "p-2", updatedAt: "2026-11-17T03:00:00Z" },
            { id: "s-x", title: "다", projectId: "p-hidden", updatedAt: "2026-11-17T09:00:00Z" },
            { id: "s-h", title: "하모니와의 대화", instanceId: "d-h", dm: true, updatedAt: "2026-11-17T10:00:00Z" },
        ];

        expect(sessionsLanding(null, { deployments, sessions, projects })).toBe("/projects/p-2");
        expect(sessionsLanding(null, { deployments, sessions: [], projects })).toBe("/projects/p-1");
        expect(sessionsLanding("d-1", { deployments, sessions, projects })).toBeUndefined();
        expect(sessionsLanding(null, { deployments, sessions, projects }, { drafting: true })).toBe("/sessions?instance=d-h");
    });

    it("프로젝트가 하나도 없으면 받는 이 없이 연 /sessions 는 하모니와의 DM 으로 간다. DM 세션이 없으면 하모니에게 첫 메시지를 보낼 화면이다", () =>
    {
        const sessions = [{ id: "s-1", title: "카피와의 대화", instanceId: "d-1", dm: true }, { id: "s-h", title: "하모니와의 대화", instanceId: "d-h", dm: true }];

        expect(sessionsLanding(null, { deployments, sessions })).toBe("/sessions/s-h");
        expect(sessionsLanding("", { deployments, sessions })).toBe("/sessions/s-h");
        expect(sessionsLanding(null, { deployments, sessions: [{ id: "s-2", title: "채널", instanceId: "d-h" }] })).toBe("/sessions?instance=d-h");
        expect(sessionsLanding("d-1", { deployments, sessions })).toBeUndefined();
        expect(sessionsLanding(null, { deployments: [{ id: "d-1", name: "카피라이터" }], sessions })).toBeUndefined();
    });

    it("검색 창에서 적던 글을 들고 온 /sessions 는 DM 세션이 있어도 하모니에게 첫 메시지를 보낼 화면이다 — 들고 온 글을 잃지 않는다", () =>
    {
        const sessions = [{ id: "s-h", title: "하모니와의 대화", instanceId: "d-h", dm: true }];

        expect(sessionsLanding(null, { deployments, sessions }, { drafting: true })).toBe("/sessions?instance=d-h");
    });
});

describe("켜진 메뉴", () =>
{
    const agents = [{ href: "/agents/overview" }, { href: "/agents/new" }, { href: "/agents" }, { href: "/agents/sessions" }, { href: "/agents/deployments" }];

    it("여럿이 맞으면 주소가 가장 긴 메뉴가 켜진다", () =>
    {
        expect(activeHref(agents, "/agents/new")).toBe("/agents/new");
        expect(activeHref(agents, "/agents/deployments")).toBe("/agents/deployments");
    });

    it("상세 화면은 그 목록의 메뉴를 켠다", () =>
    {
        expect(activeHref(agents, "/agents/abc")).toBe("/agents");
        expect(activeHref(agents, "/agents/abc/deploy")).toBe("/agents");
    });

    it("exact 메뉴는 주소가 같을 때만 켜진다", () =>
    {
        const teams = [{ href: "/teams", exact: true }];

        expect(activeHref(teams, "/teams")).toBe("/teams");
        expect(activeHref(teams, "/teams/t-1/settings")).toBeUndefined();
    });
});

describe("「내 활동」의 배지", () =>
{
    it("배지는 승인을 기다리는 요청과 읽지 않은 알림을 더한 수이고, 읽어 주는 이름은 둘을 나눠 적는다", () =>
    {
        expect(activityBadge("내 활동", 1, 2)).toEqual({ count: 3, label: "내 활동, 승인을 기다리는 요청 1개, 읽지 않은 알림 2개" });
        expect(activityBadge("내 활동", 0, 2)).toEqual({ count: 2, label: "내 활동, 읽지 않은 알림 2개" });
        expect(activityBadge("내 활동", 0, 0)).toEqual({ count: 0, label: "내 활동" });
    });
});
