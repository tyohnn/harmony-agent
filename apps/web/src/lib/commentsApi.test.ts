import { describe, expect, it } from "vitest";

import { commentsFrame, commentsFrameOf, threadOf, threadsOf } from "./commentsApi";

const THREAD = {
    id: "th1",
    sessionId: "s1",
    toolUseId: "tu1",
    appId: "sample-todo",
    anchor: { kind: "point", x: 10, y: 20 },
    createdBy: "u1",
    createdAt: "2026-11-12T00:00:00.000Z",
    comments: [{ id: "c1", threadId: "th1", authorKind: "person", authorId: "u1", authorName: "김지수", body: "고쳐 주세요", createdAt: "2026-11-12T00:00:00.000Z" }],
};

describe("화면 댓글의 창구 답 읽기", () =>
{
    it("고정점을 읽을 수 있는 스레드만 읽고 못 읽는 스레드는 건너뛴다", () =>
    {
        expect(threadOf(THREAD)?.id).toBe("th1");
        expect(threadOf({ ...THREAD, anchor: { kind: "nowhere" } })).toBeUndefined();
        expect(threadsOf({ threads: [THREAD, { id: "broken" }] }).map((thread) => thread.id)).toEqual(["th1"]);
        expect(threadsOf({})).toEqual([]);
    });
});

describe("댓글 신호의 한 줄", () =>
{
    it("버전과 스레드 줄을 지어 그대로 읽어 낸다", () =>
    {
        const snapshot = commentsFrameOf(commentsFrame("v1", { threads: [THREAD] }));

        expect(snapshot?.version).toBe("v1");
        expect(snapshot?.threads.map((thread) => thread.id)).toEqual(["th1"]);
    });

    it("볼 수 없게 된 세션의 줄은 버전이 없고 스레드가 비어 화면이 신호를 거두게 한다", () =>
    {
        expect(commentsFrameOf(commentsFrame(undefined, undefined))).toEqual({ threads: [], version: undefined });
    });

    it("줄 바꿈이 없는 한 줄이라 SSE 의 data 한 줄에 그대로 실린다", () =>
    {
        expect(commentsFrame("v1", { threads: [{ ...THREAD, comments: [{ ...THREAD.comments[0], body: "첫 줄\n둘째 줄" }] }] })).not.toContain("\n");
    });

    it("모양이 다른 줄은 읽지 않는다", () =>
    {
        expect(commentsFrameOf("그냥 지문")).toBeUndefined();
        expect(commentsFrameOf(JSON.stringify({ version: 1, threads: [] }))).toBeUndefined();
    });
});
