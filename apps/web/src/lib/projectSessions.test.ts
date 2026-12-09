import { describe, expect, it } from "vitest";

import { projectSessionGroups, searchSessionGroups, sessionOfThread, sessionStateOf } from "./projectSessions";

const line = (sessionId: string, status: "starting" | "running" | "waiting" | "finished" | "failed", updatedAt: string, extra: Record<string, unknown> = {}) => ({
    sessionId,
    agent: `에이전트 ${sessionId}`,
    title: `${sessionId} 의 제목`,
    status,
    summary: `${sessionId} 의 마지막 말`,
    said: 3,
    startedAt: "2026-11-17T00:00:00Z",
    updatedAt,
    ...extra,
});

const closed = { at: "2026-11-17T01:00:00Z", type: "user" as const, by: "김지수", result: "" };

describe("프로젝트의 세션 묶음", () =>
{
    const sessions = [
        line("s-run", "running", "2026-11-17T09:00:00Z", { threadId: "m-1", title: "20대 캠핑 인구 조사해 줘\n자세히" }),
        line("s-wait", "waiting", "2026-11-17T08:00:00Z", { threadId: "m-2" }),
        line("s-fin", "finished", "2026-11-17T07:00:00Z", { threadId: "m-3" }),
        line("s-fail", "failed", "2026-11-17T10:00:00Z", { threadId: "m-3" }),
        line("s-closed", "waiting", "2026-11-17T06:00:00Z", { closed }),
        line("s-start", "starting", "2026-11-17T12:00:00Z", { task: { id: "k1", status: "in_progress", root: true } }),
    ];
    const groups = projectSessionGroups(sessions);

    it("세션은 답을 기다리는 것 · 실행 중인 것(시작하는 중 포함) · 쉬는 것(턴이 끝났거나 실패) · 사람이 완료한 것으로 묶이고, 묶음 안은 최근에 움직인 차례다", () =>
    {
        expect(groups.waiting.map((row) => row.sessionId)).toEqual(["s-wait"]);
        expect(groups.running.map((row) => row.sessionId)).toEqual(["s-start", "s-run"]);
        expect(groups.idle.map((row) => row.sessionId)).toEqual(["s-fail", "s-fin"]);
        expect(groups.done.map((row) => row.sessionId)).toEqual(["s-closed"]);
    });

    it("끝낸 세션은 실행 상태와 상관없이 「해결됨」이고, 다시 열린 세션은 실행 상태대로 돌아간다", () =>
    {
        expect(groups.done.find((row) => row.sessionId === "s-closed")?.state).toBe("done");
        expect(projectSessionGroups([line("s-closed", "waiting", "2026-11-17T06:00:00Z")]).waiting.map((row) => row.sessionId)).toEqual(["s-closed"]);
    });

    it("줄의 제목은 세션 제목의 첫 줄이고, 답할 스레드(뿌리 메시지의 번호) · 작업 · 맡은 에이전트 · 마지막 말 · 메시지 수를 함께 든다", () =>
    {
        expect(groups.running.find((row) => row.sessionId === "s-start")).toMatchObject({ taskId: "k1" });
        expect(groups.running.find((row) => row.sessionId === "s-start")?.threadId).toBeUndefined();
        expect(groups.running.find((row) => row.sessionId === "s-run")).toMatchObject({
            threadId: "m-1",
            title: "20대 캠핑 인구 조사해 줘",
            agent: "에이전트 s-run",
            summary: "s-run 의 마지막 말",
            said: 3,
            state: "running",
        });
    });

    it("받은편지함의 옛 스레드 주소(?thread=)는 그 스레드의 세션을 연다. 세션이 여럿이면 최근에 움직인 것이고, 모르는 스레드는 열지 않는다", () =>
    {
        expect(sessionOfThread(groups, "m-2")).toBe("s-wait");
        expect(sessionOfThread(groups, "m-3")).toBe("s-fail");
        expect(sessionOfThread(groups, "m-404")).toBeUndefined();
        expect(sessionOfThread(groups, undefined)).toBeUndefined();
    });

    it("세션 검색은 제목 · 마지막 말 · 맡은 에이전트에서 대소문자를 가리지 않고 찾고, 빈 검색어는 묶음을 그대로 둔다", () =>
    {
        const ids = (shown: ReturnType<typeof searchSessionGroups>): ReadonlyArray<string> => [...shown.waiting, ...shown.running, ...shown.idle, ...shown.done].map((row) => row.sessionId);

        expect(ids(searchSessionGroups(groups, "캠핑"))).toEqual(["s-run"]);
        expect(ids(searchSessionGroups(groups, "S-FAIL 의 마지막"))).toEqual(["s-fail"]);
        expect(ids(searchSessionGroups(groups, "에이전트 s-wait"))).toEqual(["s-wait"]);
        expect(searchSessionGroups(groups, "  ")).toBe(groups);
        expect(ids(searchSessionGroups(groups, "없는 말"))).toEqual([]);
    });

    it("세션의 상태는 기다림 · 실행 · 유휴 · 해결됨 넷으로 접힌다", () =>
    {
        expect((["starting", "running", "waiting", "finished", "failed"] as const).map((status) => sessionStateOf(status, false))).toEqual(["running", "running", "waiting", "idle", "idle"]);
        expect(sessionStateOf("running", true)).toBe("done");
    });
});
