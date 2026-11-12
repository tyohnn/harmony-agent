import { describe, expect, it } from "vitest";

import { EMPTY_SHELL, shellViewOf, type ShellBodies, type ShellBody } from "./shellView";

/**
 * 셸 둘레가 그리는 값. 창구 여섯의 답을 사이드바 목록과 「내 활동」 배지의 두 수로 접는다.
 */
const ok = (value: unknown): ShellBody => ({ status: 200, text: JSON.stringify(value) });
const failed: ShellBody = { status: 500, text: "{\"error\":\"잠시 뒤 다시 해 주세요.\"}" };

const bodies = (patch: Partial<ShellBodies> = {}): ShellBodies => ({
    sessions: ok([
        { id: "s-1", title: "카피", pinned: false, status: "waiting" },
        { id: "s-2", title: "초안", pinned: true, status: "running" },
        { id: "s-3", title: "스레드", pinned: false, status: "waiting", threadId: "m-1" },
    ]),
    projects: ok([{ id: "p-1", name: "프로젝트", pinned: false, teamIds: [] }]),
    teams: ok([{ id: "t-1", name: "팀" }]),
    instances: ok([{ id: "d-1", name: "카피라이터" }]),
    inbox: ok([]),
    unread: ok([{ id: "n-1" }, { id: "n-2" }]),
    ...patch,
});

describe("셸 둘레의 값", () =>
{
    it("목록 넷과 배지의 두 수(승인을 기다리는 세션 · 읽지 않은 알림)를 한 번에 접는다", () =>
    {
        const view = shellViewOf(bodies());

        expect(view.lists.sessions.map((session) => session.id)).toEqual(["s-1", "s-2", "s-3"]);
        expect(view.lists.projects.map((project) => project.id)).toEqual(["p-1"]);
        expect(view.lists.teams.map((team) => team.id)).toEqual(["t-1"]);
        expect(view.lists.deployments.map((deployment) => deployment.id)).toEqual(["d-1"]);
        expect(view.waiting).toBe(2);
        expect(view.unread).toBe(2);
    });

    it("읽지 않은 알림이 없으면 배지의 수는 0 이다", () =>
    {
        expect(shellViewOf(bodies({ unread: ok([]) })).unread).toBe(0);
    });

    it("한 창구가 실패하면 그 몫만 비고 나머지는 선다", () =>
    {
        const view = shellViewOf(bodies({ sessions: failed, unread: { status: 401, text: "{}" } }));

        expect(view.lists.sessions).toEqual([]);
        expect(view.waiting).toBe(0);
        expect(view.unread).toBe(0);
        expect(view.lists.projects).toHaveLength(1);
        expect(view.lists.teams).toHaveLength(1);
    });

    it("깨진 몸이나 배열이 아닌 몸은 빈 목록이다", () =>
    {
        const view = shellViewOf(bodies({ teams: { status: 200, text: "<html>" }, projects: ok({ error: "x" }) }));

        expect(view.lists.teams).toEqual([]);
        expect(view.lists.projects).toEqual([]);
    });

    it("읽지 못한 처음 셸은 빈 목록과 0 이고 지문이 비어 있다(신호 창구가 붙으면 곧 다시 그린다)", () =>
    {
        expect(EMPTY_SHELL).toEqual({ lists: { sessions: [], projects: [], teams: [], deployments: [] }, waiting: 0, unread: 0, digest: "" });
    });
});
