import { describe, expect, it } from "vitest";

import { ANSWER_WAIT_MS, answerState, liveWanted, watchCount, withWatch } from "./commentLive";

describe("화면 댓글의 신호를 받을 때", () =>
{
    it("탭이 보이고 댓글 층이 선 화면이 있고 댓글 모드가 켜져 있고 버전을 읽었을 때만 받는다", () =>
    {
        expect(liveWanted({ visible: true, widgets: 1, commenting: true, version: "v1" })).toBe(true);
        expect(liveWanted({ visible: true, widgets: 3, commenting: true, version: "v1" })).toBe(true);
    });

    it("탭이 가려졌거나 서 있는 화면이 없으면 받지 않는다", () =>
    {
        expect(liveWanted({ visible: false, widgets: 2, commenting: true, version: "v1" })).toBe(false);
        expect(liveWanted({ visible: true, widgets: 0, commenting: true, version: "v1" })).toBe(false);
    });

    it("댓글 모드를 끈 동안은 받지 않는다(핀 · 목록 · 스레드 칸이 서지 않는다)", () =>
    {
        expect(liveWanted({ visible: true, widgets: 2, commenting: false, version: "v1" })).toBe(false);
    });

    it("버전을 읽지 못한 세션(볼 수 없는 세션)은 받지 않는다", () =>
    {
        expect(liveWanted({ visible: true, widgets: 1, commenting: true, version: undefined })).toBe(false);
    });
});

describe("댓글 층이 선 화면의 수", () =>
{
    it("같은 화면을 여러 위치가 등록해도 한 화면으로 세고, 모두 거두면 삭제한다", () =>
    {
        const once = withWatch(new Map(), "t1", 1);
        const twice = withWatch(once, "t1", 1);
        const other = withWatch(twice, "t2", 1);

        expect(watchCount(other)).toBe(2);
        expect(watchCount(withWatch(other, "t1", -1))).toBe(2);
        expect(watchCount(withWatch(withWatch(other, "t1", -1), "t1", -1))).toBe(1);
        expect(watchCount(withWatch(new Map(), "t1", -1))).toBe(0);
    });
});

describe("에이전트를 멘션한 스레드의 처지", () =>
{
    it("호출한 스레드가 없으면 턴이 실행되든 끝났든 아무 처지도 아니다", () =>
    {
        expect(answerState({ awaiting: false, busy: true, waited: false })).toBe("none");
        expect(answerState({ awaiting: false, busy: false, waited: true })).toBe("none");
    });

    it("턴이 실행되는 동안은 답하는 중이다", () =>
    {
        expect(answerState({ awaiting: true, busy: true, waited: false })).toBe("answering");
    });

    it("턴이 끝났는데 답이 아직이면 기한 안에는 기다리고, 기한이 지나면 답하지 못한 것이다", () =>
    {
        expect(answerState({ awaiting: true, busy: false, waited: false })).toBe("settling");
        expect(answerState({ awaiting: true, busy: false, waited: true })).toBe("gave-up");
    });

    it("기한은 턴이 끝나고 답이 달리기까지의 시간을 넉넉히 덮는다", () =>
    {
        expect(ANSWER_WAIT_MS).toBeGreaterThanOrEqual(5_000);
    });
});
