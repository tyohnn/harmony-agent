import { describe, expect, it } from "vitest";

import { activeHref, activityBadge, appsTabOf, channelOf, drillsDown, layerOf, sessionsLanding, sidebarSections, waitingCount } from "./nav";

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
        expect(["/apps", "/apps/notion", "/apps/open/x", "/apps/org/brief", "/apps/defaults", "/apps/defaultsx", "/drive"].map(appsTabOf)).toEqual(["apps", "apps", "apps", "apps", "defaults", "apps", undefined]);
    });

    it("깃허브 · 팀 템플릿은 사용자 지정 겹이고 상세와 넣기도 그렇다. 스킬 · 커넥터 · 조직 앱은 앱 겹이다", () =>
    {
        expect(["/apps/skills/sk-1", "/apps/skills/upload", "/apps/connectors/notion", "/apps/org/brief"].map(layerOf)).toEqual(["apps", "apps", "apps", "apps"]);
        expect(["/customize/github", "/customize/templates", "/customize/templates/tp-1", "/customize/templates/tp-1/inject"].map(layerOf))
            .toEqual(Array.from({ length: 4 }, () => "customize"));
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

describe("맨 위 겹의 묶음", () =>
{
    const teams = [{ id: "t-2", name: "콘텐츠" }, { id: "t-1", name: "디자인", visibility: "private" as const }];
    const projects = [
        { id: "p-2", name: "나중 캠페인", pinned: false, teamIds: ["t-1", "t-2"], visibility: "private" as const },
        { id: "p-1", name: "가을 캠페인", pinned: false, teamIds: ["t-2", "t-gone"], visibility: "public" as const },
        { id: "p-3", name: "옛 프로젝트", pinned: true, teamIds: [] },
    ];
    const deployments = [{ id: "d-2", name: "리서처" }, { id: "d-1", name: "카피라이터" }, { id: "d-h", name: "하모니", harmony: true }];
    const sessions = [
        { id: "s-8", title: "하모니와의 대화", instanceId: "d-h", dm: true, status: "finished" },
        { id: "s-7", title: "콘텐츠 · 11월 5일", instanceId: "d-2", channel: { key: "team:t-2", day: "2026-11-05" }, status: "waiting" },
        { id: "s-6", title: "팀 채널의 스레드", threadId: "m-1", instanceId: "d-2", status: "waiting" },
        { id: "s-5", title: "스레드", projectId: "p-1", instanceId: "d-1", status: "waiting" },
        { id: "s-4", title: "새 글", instanceId: "d-1", dm: true, status: "waiting" },
        { id: "s-3", title: "혼자 연 세션", status: "finished" },
        { id: "s-2", title: "DM 전에 연 세션", instanceId: "d-1", status: "finished" },
        { id: "s-1", title: "더 지난 세션" },
    ];
    const sections = sidebarSections({ teams, projects, deployments, sessions });

    it("팀은 팀마다 한 줄이고 이름 차례이며, 비공개 팀은 닫힌 채널이다", () =>
    {
        expect(sections.teams.map((team) => [team.name, team.closed])).toEqual([["디자인", true], ["콘텐츠", false]]);
    });

    it("채널은 고정한 것이 먼저, 그다음 이름 차례이고, 참여한 팀을 배지로 단다", () =>
    {
        expect(sections.channels.map((channel) => channel.name)).toEqual(["옛 프로젝트", "가을 캠페인", "나중 캠페인"]);
        expect(sections.channels.find((channel) => channel.id === "p-2")?.teams.map((team) => team.name)).toEqual(["디자인", "콘텐츠"]);
    });

    it("삭제한 팀은 배지에서 빠지고, 비공개 프로젝트만 닫힌 채널이다. 공개 여부가 없는 옛 프로젝트는 공개다", () =>
    {
        expect(sections.channels.find((channel) => channel.id === "p-1")?.teams).toEqual([{ id: "t-2", name: "콘텐츠" }]);
        expect(sections.channels.map((channel) => channel.closed)).toEqual([false, false, true]);
    });

    it("배포마다 DM 한 줄이고 그 배포와 나의 DM 세션으로 간다. DM 이 없으면 비어 있고 DM 전에 연 세션으로는 가지 않는다", () =>
    {
        expect(sections.directs.map((direct) => [direct.name, direct.dmSessionId])).toEqual([["리서처", undefined], ["카피라이터", "s-4"]]);
    });

    it("DM 의 기다림 표시는 그 배포와 나의 DM 세션만 본다. 채널의 스레드와 코디네이터의 채널 세션은 세지 않는다", () =>
    {
        expect(sections.directs.map((direct) => direct.waiting)).toEqual([false, true]);
    });

    it("하모니와의 DM 은 「다이렉트 메시지」 묶음 맨 위의 따로 선 한 줄이고, 다른 배포의 줄(이름 차례)에는 다시 서지 않는다", () =>
    {
        expect(sections.harmony).toEqual({ id: "d-h", name: "하모니", dmSessionId: "s-8", waiting: false, busy: false });
        expect(sections.directs.map((direct) => direct.id)).not.toContain("d-h");
    });

    it("하모니가 목록에 없으면 하모니 줄은 서지 않는다 — 빈 줄을 그리지 않는다", () =>
    {
        const without = sidebarSections({ teams, projects, deployments: deployments.filter((deployment) => deployment.harmony !== true), sessions });

        expect(without.harmony).toBeUndefined();
        expect(Object.keys(without)).not.toContain("harmony");
        expect(without.directs.map((direct) => direct.name)).toEqual(["리서처", "카피라이터"]);
    });

    it("「최근 세션」 묶음은 없다. 배포 없이 연 세션은 사이드바에 서지 않는다(2026-11-08)", () =>
    {
        expect(Object.keys(sections)).not.toContain("recent");
        expect([...sections.directs, ...(sections.harmony === undefined ? [] : [sections.harmony])].map((direct) => direct.dmSessionId)).not.toContain("s-3");
    });

    it("승인을 기다리는 세션의 수를 센다", () =>
    {
        expect(waitingCount(sessions)).toBe(4);
    });
});

describe("받는 이 없이 연 /sessions", () =>
{
    const deployments = [{ id: "d-1", name: "카피라이터" }, { id: "d-h", name: "하모니", harmony: true }];

    it("받는 이 없이 연 /sessions 는 하모니와의 DM 으로 간다. DM 세션이 없으면 하모니에게 첫 메시지를 보낼 화면이다", () =>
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
