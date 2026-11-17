import { describe, expect, it } from "vitest";

import { conversationInsights, filterSessions, type SharedSession } from "./shared-conversations";

const session = (id: string, org: string, startedAt: string, messages: SharedSession["messages"]): SharedSession => ({ session_id: id, started_at: startedAt, org, pseudonymized: true, messages });

const A = session("a", "조직 1a2b", "2026-11-05T00:00:00.000Z", [
    { role: "user", text: "우유 사기 카드 만들어 줘", at: 1 },
    { role: "tool", tool_use_id: "t1", tool: "add_card", input: { title: "우유" }, output: "ok", at: 2 },
    { role: "assistant", text: "만들었어요", at: 3 },
]);

const B = session("b", "조직 9z8y", "2026-11-06T00:00:00.000Z", [
    { role: "user", text: "카드 보여 줘", at: 1 },
    { role: "tool", tool_use_id: "t2", tool: "list_cards", input: {}, output: "boom", is_error: true, at: 2 },
    { role: "tool", tool_use_id: "t3", tool: "list_cards", input: {}, output: "[]", at: 3 },
]);

describe("공유된 세션", () =>
{
    it("도구 · 실패 · 텍스트로 세션을 거르고, 텍스트는 사용자 메시지 · 답 · 도구의 입출력에서 대소문자 없이 찾는다", () =>
    {
        expect(filterSessions([A, B], { tool: "add_card" }).map((row) => row.session_id)).toEqual(["a"]);
        expect(filterSessions([A, B], { failedOnly: true }).map((row) => row.session_id)).toEqual(["b"]);
        expect(filterSessions([A, B], { query: "우유" }).map((row) => row.session_id)).toEqual(["a"]);
        expect(filterSessions([A, B], { query: "BOOM" }).map((row) => row.session_id)).toEqual(["b"]);
        expect(filterSessions([A, B], { query: "  ", tool: "" })).toHaveLength(2);
    });

    it("요약은 세션 · 조직 · 사용자 메시지 · 도구 호출 · 실패를 세고, 도구는 많이 호출된 턴, 첫 메시지는 최근 세션이 앞이다", () =>
    {
        expect(conversationInsights([A, B])).toEqual({
            sessions: 2,
            orgs: 2,
            userTurns: 2,
            toolCalls: 3,
            failedCalls: 1,
            tools: [{ tool: "list_cards", calls: 2, failures: 1 }, { tool: "add_card", calls: 1, failures: 0 }],
            firstPrompts: [{ sessionId: "b", org: "조직 9z8y", text: "카드 보여 줘" }, { sessionId: "a", org: "조직 1a2b", text: "우유 사기 카드 만들어 줘" }],
        });
    });
});
