import { describe, expect, it } from "vitest";

import { partsIssueText } from "./definitionParts";

describe("정의의 앱 · 규칙 · 트리거의 오류 글", () =>
{
    it("고칠 곳마다 무엇을 고칠지 해요체 한 줄로 알린다", () =>
    {
        expect(partsIssueText("too_many_rules")).toBe("규칙은 30줄까지 적을 수 있어요.");
        expect(partsIssueText("bad_timezone")).toContain("Asia/Seoul");
        expect(partsIssueText("empty_message")).toContain("보낼 말");
    });
});
