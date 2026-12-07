import { describe, expect, it } from "vitest";

import { approvalNote, approvalSide } from "./approvals";

describe("승인 카드를 누가 누르나(12b)", () =>
{
    const minji = { userId: "u-minji", name: "민지" };

    it("내가 시작한 턴의 승인 카드에는 단추가 서고, 남이 시작한 턴에는 기다리는 중으로만 선다", () =>
    {
        expect(approvalSide(minji, "u-minji")).toBe("answer");
        expect(approvalSide(minji, "u-seojun")).toBe("wait");
    });

    it("사람 없이 시작한 턴은 단추가 서고, 들어온 사람을 아직 모르면 단추를 잠근다", () =>
    {
        expect(approvalSide(undefined, "u-seojun")).toBe("answer");
        expect(approvalSide(minji, undefined)).toBe("unknown");
    });

    it("다른 사람이 만든 프로젝트의 대화는 누가 시작했든 단추 없이 「보기만 할 수 있어요.」가 선다", () =>
    {
        expect(approvalSide(minji, "u-minji", true)).toBe("view");
        expect(approvalSide(undefined, "u-seojun", true)).toBe("view");
        expect(approvalNote("view", minji, "승인")).toBe("보기만 할 수 있어요.");
        expect(approvalNote("answer", undefined, "승인")).toBeUndefined();
    });
});
