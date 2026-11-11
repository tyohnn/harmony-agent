import { describe, expect, it } from "vitest";

import { COMMENT_POLL_MS, commentPollMs, knownVersion, refusedRead, versionChanged, watchCount, withWatch } from "./commentPoll";

describe("댓글을 다시 읽는 간격", () =>
{
    it("탭이 보이고 세션에 앱 화면이 하나라도 서 있으면 몇 초마다 다시 읽는다 — 다른 사람이 단 댓글과 에이전트의 답이 새로고침 없이 선다", () =>
    {
        expect(commentPollMs({ visible: true, widgets: 1 })).toBe(COMMENT_POLL_MS);
        expect(commentPollMs({ visible: true, widgets: 3 })).toBe(COMMENT_POLL_MS);
        expect(COMMENT_POLL_MS).toBeLessThanOrEqual(5_000);
    });

    it("탭이 가려졌거나 앱 화면이 없는 세션은 다시 읽지 않는다 — 보지 않는 동안 창구를 두드리지 않는다", () =>
    {
        expect(commentPollMs({ visible: false, widgets: 2 })).toBeUndefined();
        expect(commentPollMs({ visible: true, widgets: 0 })).toBeUndefined();
    });

    it("읽기가 거절되면(401 · 403 · 404) 그 뒤로 다시 읽지 않는다 — 세션을 더 볼 수 없는데 창구를 계속 두드리지 않는다. 그 밖의 실패(네트워크 · 5xx)는 다시 읽는다", () =>
    {
        expect(commentPollMs({ visible: true, widgets: 1, refused: true })).toBeUndefined();
        expect([401, 403, 404].map(refusedRead)).toEqual([true, true, true]);
        expect([500, 502, undefined].map(refusedRead)).toEqual([false, false, false]);
    });
});

describe("댓글을 다시 읽을 화면 세기", () =>
{
    it("같은 화면을 두 자리가 함께 등록하면 둘 다 거둘 때까지 센다 — 대화 안과 크게 보기 사이를 오가는 동안 다시 읽기가 멈추지 않는다", () =>
    {
        const twice = withWatch(withWatch(new Map(), "toolu_a", 1), "toolu_a", 1);
        const once = withWatch(twice, "toolu_a", -1);

        expect(watchCount(twice)).toBe(1);
        expect(watchCount(once)).toBe(1);
        expect(watchCount(withWatch(once, "toolu_a", -1))).toBe(0);
    });

    it("화면마다 따로 세고, 등록하지 않은 화면을 거둬도 음수로 내려가지 않는다", () =>
    {
        const two = withWatch(withWatch(new Map(), "toolu_a", 1), "toolu_b", 1);

        expect(watchCount(two)).toBe(2);
        expect(watchCount(withWatch(new Map(), "toolu_c", -1))).toBe(0);
    });
});


describe("댓글의 버전으로 다시 읽을지 정하기", () =>
{
    it("버전이 아는 것과 같으면 스레드 목록을 다시 읽지 않고, 다르면 읽는다 — 바뀐 것이 없을 때는 가벼운 버전만 오간다", () =>
    {
        expect(versionChanged("v1", "v1")).toBe(false);
        expect(versionChanged("v1", "v2")).toBe(true);
    });

    it("처음 받은 버전도 다시 읽는다 — 세션을 열 때 읽은 뒤 첫 버전을 받기까지 달린 댓글을 놓치지 않는다", () =>
    {
        expect(versionChanged(undefined, "v1")).toBe(true);
    });

    it("다시 읽기에 실패하면 아는 버전을 그대로 둔다 — 다음 물음에 같은 버전을 받아도 다시 읽는다", () =>
    {
        expect(knownVersion("v1", "v2", true)).toBe("v2");
        expect(knownVersion("v1", "v2", false)).toBe("v1");
        expect(versionChanged(knownVersion("v1", "v2", false), "v2")).toBe(true);
        expect(knownVersion(undefined, "v1", false)).toBeUndefined();
    });
});
