import { describe, expect, it } from "vitest";

import { eventText } from "./store";

describe("제출 화면의 텍스트", () =>
{
    it("심사의 이벤트를 누가 무엇을 했는지 한 줄로 적는다", () =>
    {
        expect(eventText({ at: "t", actor: { kind: "agent" }, kind: "agent-note", note: "첫 버전이에요." })).toBe("1차 검토 · 검토했어요");
        expect(eventText({ at: "t", actor: { kind: "reviewer" }, kind: "rejected" })).toBe("심사자 · 거절했어요");
    });
});
