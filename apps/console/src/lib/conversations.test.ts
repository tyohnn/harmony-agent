import { describe, expect, it } from "vitest";

import { messageBody, messageHead } from "./conversations";

describe("공유된 대화의 줄", () =>
{
    it("머리는 사람 · 답 · 도구 이름이고 실패한 도구에는 실패를 붙인다", () =>
    {
        expect(messageHead({ role: "user", text: "안녕", at: 1 })).toBe("사람");
        expect(messageHead({ role: "assistant", text: "네", at: 2 })).toBe("답");
        expect(messageHead({ role: "tool", tool_use_id: "a", tool: "list_cards", input: {}, is_error: true, at: 3 })).toBe("도구 · list_cards · 실패");
    });

    it("도구의 글은 넣은 값과 결과를 한 줄씩 적는다", () =>
    {
        expect(messageBody({ role: "tool", tool_use_id: "a", tool: "add_card", input: { title: "우유" }, output: "ok", at: 1 })).toBe("넣은 값 {\"title\":\"우유\"}\n결과 ok");
        expect(messageBody({ role: "user", text: "안녕", at: 1 })).toBe("안녕");
    });
});
