import { describe, expect, it } from "vitest";

import { isPrefetch, projectOfPath } from "./lastProject";
import { activeHref, activityBadge, channelOf, drillsDown, driveSections, layerOf, homeLanding, PROJECT_TONES, projectCards, waitingCount } from "./nav";

describe("사이드바의 겹", () =>
{
    it("에이전트 · 앱 · 드라이브 아래의 주소는 그 루트 메뉴의 겹이다", () =>
    {
        expect(["/agents", "/agents/abc", "/agents/abc/hire", "/agents/hired/d-1"].map(layerOf)).toEqual(["agents", "agents", "agents", "agents"]);
        expect(["/apps", "/apps/mine", "/apps/notion", "/drive"].map(layerOf)).toEqual(["apps", "apps", "apps", "drive"]);
    });

    it("드라이브만 2차 사이드바로 들어가고, 에이전트 · 사용자 지정 · 앱은 맨 위 겹을 그대로 둔다", () =>
    {
        expect((["home", "agents", "customize", "apps", "drive"] as const).map(drillsDown)).toEqual([false, false, false, false, true]);
    });

    it("깃허브 · 팀 템플릿은 사용자 지정 겹이고 상세와 넣기도 그렇다. 앱 상세의 탭과 파일은 앱 겹이다", () =>
    {
        expect(["/apps/notion/permissions", "/apps/brief/files", "/apps/brief/files/skills/weekly/SKILL.md", "/apps/review"].map(layerOf)).toEqual(["apps", "apps", "apps", "apps"]);
        expect(["/customize/github", "/customize/defaults"].map(layerOf)).toEqual(["customize", "customize"]);
        expect(layerOf("/customizex")).toBe("home");
    });

    it("세션 · 프로젝트 채널은 맨 위 겹이고, 이름이 겹으로 시작하기만 하는 주소도 그렇다", () =>
    {
        expect(["/sessions", "/sessions/s-1", "/projects/p-1", "/agentsx", "/drivex"].map(layerOf)).toEqual(["home", "home", "home", "home", "home"]);
    });
});

describe("채널의 주소", () =>
{
    it("프로젝트 화면은 프로젝트 채널이다. 걷은 팀 화면의 주소는 채널이 아니다", () =>
    {
        expect(channelOf("/projects/p%201")).toEqual({ kind: "project", id: "p 1" });
        expect(channelOf("/teams/t-1")).toBeUndefined();
    });

    it("목록 화면과 더 깊은 주소는 채널이 아니다", () =>
    {
        expect(channelOf("/projects")).toBeUndefined();
        expect(channelOf("/projects/p-1/settings")).toBeUndefined();
        expect(channelOf("/sessions/s-1")).toBeUndefined();
    });
});

describe("사이드바의 프로젝트 카드", () =>
{
    const projects = [
        { id: "p-2", name: "나중 캠페인", pinned: false, visibility: "private" as const },
        { id: "p-1", name: "가을 캠페인", pinned: false, visibility: "public" as const },
        { id: "p-3", name: "옛 프로젝트", pinned: true },
        { id: "p-4", name: "고요한 프로젝트", pinned: false },
    ];
    const sessions = [
        { id: "s-9", title: "가을 스레드", projectId: "p-1", status: "running", updatedAt: "2026-11-17T09:00:00Z" },
        { id: "s-8", title: "가을 질문", projectId: "p-1", status: "waiting", updatedAt: "2026-11-16T09:00:00Z" },
        { id: "s-7", title: "가을 끝난 것", projectId: "p-1", status: "finished", updatedAt: "2026-11-10T09:00:00Z" },
        { id: "s-6", title: "나중 스레드", projectId: "p-2", status: "starting", updatedAt: "2026-11-12T09:00:00Z" },
        { id: "s-5", title: "프로젝트 없는 세션", instanceId: "d-h", status: "waiting", updatedAt: "2026-11-17T10:00:00Z" },
        { id: "s-4", title: "혼자 연 세션", status: "running" },
    ];
    const cards = projectCards({ projects, sessions });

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

    it("부제는 비공개 프로젝트에만 「비공개」이고, 공개 프로젝트와 공개 여부가 없는 옛 프로젝트는 비워 둔다", () =>
    {
        expect(cards.map((card) => [card.id, card.subtitle, card.closed])).toEqual([
            ["p-3", "", false],
            ["p-1", "", false],
            ["p-2", "비공개", true],
            ["p-4", "", false],
        ]);
    });

    it("카드의 색은 프로젝트 번호로 정해져 같은 프로젝트는 늘 같은 색이고, 다섯 가지 안에 있다", () =>
    {
        const again = projectCards({ projects: [...projects].reverse(), sessions });

        expect(cards.map((card) => card.tone)).toEqual(cards.map((card) => again.find((other) => other.id === card.id)?.tone));
        expect(cards.every((card) => Number.isInteger(card.tone) && card.tone >= 0 && card.tone < PROJECT_TONES)).toBe(true);
    });

    it("승인을 기다리는 세션의 수를 센다", () =>
    {
        expect(waitingCount(sessions)).toBe(2);
    });
});

describe("드라이브 겹", () =>
{
    it("드라이브의 공간은 프로젝트와 에이전트 둘이다", () =>
    {
        const sections = driveSections({
            projects: [{ id: "p-1", name: "가을 캠페인" }],
            deployments: [{ id: "d-h", name: "하모니", harmony: true }, { id: "d-1", name: "카피" }],
        });

        expect(sections.map((section) => section.label)).toEqual(["프로젝트 공간", "에이전트 공간"]);
        expect(sections.map((section) => section.spaces.map((space) => space.href))).toEqual([["/drive/projects/p-1"], ["/drive/agents/d-1"]]);
    });
});

describe("「홈」(/sessions)", () =>
{
    it("「홈」은 마지막에 연 프로젝트로 가고, 없으면 기본 프로젝트로 간다", () =>
    {
        const projects = [
            { id: "p-1", createdBy: "u-me" },
            { id: "p-theirs", isDefault: true, createdBy: "u-peer" },
            { id: "p-mine", isDefault: true, createdBy: "u-me" },
        ];

        expect(homeLanding({ lastProjectId: "p-1", me: "u-me", projects })).toBe("/projects/p-1");
        expect(homeLanding({ me: "u-me", projects })).toBe("/projects/p-mine");
        // ⚠ 볼 수 없게 된 프로젝트의 번호가 남았으면 기본 프로젝트로 가고, 소유자가 보는 남의 기본 프로젝트로는 가지 않는다
        expect(homeLanding({ lastProjectId: "p-gone", me: "u-me", projects })).toBe("/projects/p-mine");
        expect(homeLanding({ me: "u-other", projects })).toBe("/projects");

        // ⚠ 프로젝트 화면으로 온 이동만 마지막에 연 프로젝트로 적고, 미리 읽기는 적지 않는다
        expect(projectOfPath("/projects/p-1")).toBe("p-1");
        expect(projectOfPath("/projects")).toBeUndefined();
        expect(projectOfPath("/projects/p-1/settings")).toBeUndefined();
        expect(isPrefetch((name) => (name === "next-router-prefetch" ? "1" : null))).toBe(true);
        expect(isPrefetch(() => null)).toBe(false);
    });
});

describe("켜진 메뉴", () =>
{
    const agents = [{ href: "/agents/overview" }, { href: "/agents/new" }, { href: "/agents" }, { href: "/agents/sessions" }, { href: "/agents/hired" }];

    it("여럿이 맞으면 주소가 가장 긴 메뉴가 켜진다", () =>
    {
        expect(activeHref(agents, "/agents/new")).toBe("/agents/new");
        expect(activeHref(agents, "/agents/hired")).toBe("/agents/hired");
    });

    it("상세 화면은 그 목록의 메뉴를 켠다", () =>
    {
        expect(activeHref(agents, "/agents/abc")).toBe("/agents");
        expect(activeHref(agents, "/agents/abc/hire")).toBe("/agents");
    });

    it("exact 메뉴는 주소가 같을 때만 켜진다", () =>
    {
        const drive = [{ href: "/drive", exact: true }];

        expect(activeHref(drive, "/drive")).toBe("/drive");
        expect(activeHref(drive, "/drive/projects/p-1")).toBeUndefined();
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
