import { describe, expect, it } from "vitest";

import { approvalSide } from "./approvals";

describe("승인 카드를 누가 누르나(12b)", () =>
{
    const minji = { userId: "u-minji", name: "민지" };

    it("내가 시작한 턴의 승인 카드에는 버튼이 서고, 남이 시작한 턴에는 기다리는 중으로만 선다", () =>
    {
        expect(approvalSide(minji, "u-minji")).toBe("answer");
        expect(approvalSide(minji, "u-seojun")).toBe("wait");
    });

    it("사람 없이 시작한 턴은 버튼이 서고, 들어온 사람을 아직 모르면 버튼을 잠근다", () =>
    {
        expect(approvalSide(undefined, "u-seojun")).toBe("answer");
        expect(approvalSide(minji, undefined)).toBe("unknown");
    });
});
