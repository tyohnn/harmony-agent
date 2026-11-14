import { describe, expect, it } from "vitest";

import { dmKindOf, repliesByTurn, threadGroups, threadOfCall, type DmThreadRow } from "./dmThreads";

/**
 * DM 스레드의 화면 규칙(2026-11-08). 오른쪽 「스레드」 사이드 패널의 묶음, 본문에 끼우는 스레드 카드와 「n 답글」.
 */
const row = (id: string, change: Partial<DmThreadRow>): DmThreadRow => ({
    id,
    title: id,
    done: false,
    status: "finished",
    replies: 2,
    summary: "",
    createdAt: "2026-11-08T09:00:00.000Z",
    updatedAt: "2026-11-08T09:00:00.000Z",
    ...change,
});

describe("「스레드」 사이드 패널의 묶음", () =>
{
    it("스레드는 내 답변 대기 중 · 진행 중 · 해결됨으로 나뉜다. 승인을 기다리는 스레드와 답을 마친 스레드는 내 답변 대기 중이다", () =>
    {
        const groups = threadGroups([row("a", { status: "waiting" }), row("b", { status: "running" }), row("c", { done: true }), row("d", { status: "finished" }), row("e", { status: "failed" })]);

        expect(groups.waiting.map((thread) => thread.id)).toEqual(["a", "d", "e"]);
        expect(groups.running.map((thread) => thread.id)).toEqual(["b"]);
        expect(groups.done.map((thread) => thread.id)).toEqual(["c"]);
    });

    it("끝난 스레드는 실행되고 있어도 해결됨이다. 완료가 상태보다 앞선다", () =>
    {
        expect(threadGroups([row("a", { done: true, status: "running" })]).done.map((thread) => thread.id)).toEqual(["a"]);
    });

    it("묶음 안에서는 마지막으로 움직인 것이 먼저다", () =>
    {
        const groups = threadGroups([row("old", { updatedAt: "2026-11-08T08:00:00.000Z" }), row("new", { updatedAt: "2026-11-08T10:00:00.000Z" })]);

        expect(groups.waiting.map((thread) => thread.id)).toEqual(["new", "old"]);
    });
});

describe("본문에 끼우는 스레드", () =>
{
    it("DM 에서 연 thread.open 호출은 그 결과의 스레드 번호와 제목으로 카드가 된다. 실패했거나 결과를 읽지 못하거나 채널에서 맡긴 결과면 카드가 아니다", () =>
    {
        expect(threadOfCall({ name: "mcp__os__thread_open", output: JSON.stringify({ thread: "s-1", title: "표지 손보기" }), status: "succeeded" })).toEqual({ id: "s-1", title: "표지 손보기" });
        expect(threadOfCall({ name: "mcp__os__thread_open", output: "DM 에서만 스레드를 열 수 있어요.", status: "failed" })).toBeUndefined();
        expect(threadOfCall({ name: "mcp__os__drive_read", output: JSON.stringify({ thread: "s-1", title: "x" }), status: "succeeded" })).toBeUndefined();
        expect(threadOfCall({ name: "mcp__os__thread_open", output: JSON.stringify({ channel: "team:t-1", messageId: "m-1", member: "카피", sessionId: "s-2" }), status: "succeeded" })).toBeUndefined();
    });

    it("사람이 답에서 연 스레드는 그 답의 턴에 모이고, 답글 수는 그 스레드들의 답글을 더한 것이다", () =>
    {
        const replies = repliesByTurn([row("a", { turn: 1, replies: 2 }), row("b", { turn: 1, replies: 3 }), row("c", { replies: 9 }), row("d", { turn: 4, replies: 1 })]);

        expect(replies.get(1)).toEqual({ count: 5, threads: ["a", "b"] });
        expect(replies.get(4)).toEqual({ count: 1, threads: ["d"] });
        expect(replies.has(0)).toBe(false);
    });
});

describe("세션 화면이 가리는 DM 의 갈래", () =>
{
    it("세션 요약의 dm 이면 DM, dmThread 면 그 DM 의 스레드, 그 밖은 아니다", () =>
    {
        expect(dmKindOf({ id: "s-1", dm: true })).toEqual({ kind: "dm" });
        expect(dmKindOf({ id: "s-2", dmThread: { parent: "s-1", title: "표지" } })).toEqual({ kind: "thread", parent: "s-1", title: "표지" });
        expect(dmKindOf({ id: "s-3" })).toEqual({ kind: "none" });
        expect(dmKindOf(null)).toEqual({ kind: "none" });
    });
});
