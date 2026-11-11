import { describe, expect, it } from "vitest";

import { COMMENT_POLL_MS, commentPollMs } from "./commentPoll";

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
});
