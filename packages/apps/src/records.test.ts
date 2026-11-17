import { describe, expect, it } from "vitest";

import { apiUsage, developerSession, pseudonymTable, scrub, toolUsage, type ToolCallFact } from "./records";

const digest = (kind: string, id: string): string => `${kind}:${id}`.split("").reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 0xffffff, 7).toString(16).padStart(6, "0");

const NAMED = [
    { kind: "person", id: "u1", name: "주환" },
    { kind: "agent", id: "d1", name: "카드 정리 비서" },
    { kind: "agent", id: "a1", name: "카드" },
] as const;

describe("개발자 기록의 가명", () =>
{
    it("같은 사람과 같은 에이전트는 항상 같은 가명이고, 사람과 에이전트는 다른 가명을 받는다", () =>
    {
        const first = pseudonymTable(NAMED, digest);
        const again = pseudonymTable(NAMED, digest);

        expect(first.map((row) => row.pseudonym)).toEqual(again.map((row) => row.pseudonym));
        expect(first.find((row) => row.id === "u1")?.pseudonym).toMatch(/^사람-[0-9a-f]{6}$/);
        expect(first.find((row) => row.id === "d1")?.pseudonym).toMatch(/^에이전트-[0-9a-f]{6}$/);
    });

    it("텍스트 속의 이름은 긴 이름부터 가명으로 바꿔, 한 이름이 다른 이름의 앞부분이어도 섞이지 않는다", () =>
    {
        const table = pseudonymTable(NAMED, digest);
        const of = (id: string): string => table.find((row) => row.id === id)?.pseudonym ?? "";

        expect(scrub("주환 님, 카드 정리 비서가 카드 셋을 만들었어요", table)).toBe(`${of("u1")} 님, ${of("d1")}가 ${of("a1")} 셋을 만들었어요`);
    });

    it("한 글자 이름은 다른 낱말을 망가뜨리므로 텍스트 속에서 바꾸지 않는다", () =>
    {
        expect(scrub("우유 사기", pseudonymTable([{ kind: "person", id: "u2", name: "우" }], digest))).toBe("우유 사기");
    });

    it("세션 하나의 기록은 사람과 에이전트를 가명으로 적고, 말 · 답 · 도구의 입력과 출력 속 이름도 바꾼다", () =>
    {
        const table = pseudonymTable(NAMED, digest);
        const record = developerSession({
            sessionId: "s1",
            startedAt: "2026-11-05T09:00:00.000Z",
            personId: "u1",
            agentId: "d1",
            messages: [
                { role: "user", text: "주환이 부탁한 카드를 만들어 줘", at: 0 },
                { role: "tool", tool_use_id: "t1", tool: "add_card", input: { title: "주환의 우유", tags: ["주환"] }, output: "카드 정리 비서가 만들었어요", at: 1 },
                { role: "assistant", text: "만들었어요", at: 2 },
            ],
        }, table, true);
        const text = JSON.stringify(record);

        expect(record).toMatchObject({ session_id: "s1", started_at: "2026-11-05T09:00:00.000Z", pseudonymized: true });
        expect(record.person).toMatch(/^사람-/);
        expect(record.agent).toMatch(/^에이전트-/);
        expect(text).not.toContain("주환");
        expect(text).not.toContain("카드 정리 비서");
    });

    it("가명을 끄면 이름을 그대로 둔다", () =>
    {
        const record = developerSession({ sessionId: "s1", startedAt: "2026-11-05T09:00:00.000Z", personId: "u1", agentId: "d1", messages: [{ role: "user", text: "주환", at: 0 }] }, pseudonymTable(NAMED, digest), false);

        expect(record).toMatchObject({ person: "주환", agent: "카드 정리 비서", pseudonymized: false, messages: [{ text: "주환" }] });
    });
});

describe("개발자 기록의 사용량", () =>
{
    const call = (sessionId: string, tool: string, ok: boolean, at: number, source: ToolCallFact["source"] = "model"): ToolCallFact => ({ sessionId, tool, ok, at, source });

    it("도구마다 호출한 수 · 실패 · 다시 호출한 수를 세고, 모델과 화면이 호출한 수를 따로 센다", () =>
    {
        const usage = toolUsage([
            call("s1", "add_card", false, 1),
            call("s1", "add_card", true, 2),
            call("s1", "add_card", true, 3),
            call("s1", "complete_card", true, 4, "widget"),
            call("s2", "add_card", true, 1),
        ]);

        expect(usage).toEqual([
            { tool: "add_card", calls: 4, failures: 1, retries: 1, by_model: 4, by_widget: 0 },
            { tool: "complete_card", calls: 1, failures: 0, retries: 0, by_model: 0, by_widget: 1 },
        ]);
    });

    it("다시 호출한 것은 같은 세션에서 같은 도구가 실패한 바로 뒤의 부름이다. 다른 세션이나 다른 도구의 실패는 세지 않는다", () =>
    {
        const usage = toolUsage([
            call("s1", "add_card", false, 1),
            call("s2", "add_card", true, 2),
            call("s1", "list_cards", true, 3),
            call("s1", "add_card", false, 4),
            call("s1", "add_card", true, 5),
        ]);

        expect(usage.find((row) => row.tool === "add_card")).toMatchObject({ calls: 4, failures: 2, retries: 2 });
        expect(usage.find((row) => row.tool === "list_cards")).toMatchObject({ retries: 0 });
    });

    it("서버 API 는 API 마다 호출한 수와 거절 · 실패를 센다", () =>
    {
        expect(apiUsage([{ api: "memory.write", status: 200 }, { api: "memory.write", status: 403 }, { api: "drive.write", status: 409 }, { api: "memory.write", status: 401 }])).toEqual([
            { api: "drive.write", calls: 1, denied: 0, failed: 1 },
            { api: "memory.write", calls: 3, denied: 2, failed: 0 },
        ]);
    });
});
