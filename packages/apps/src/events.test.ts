import { describe, expect, it } from "vitest";

import { challengeReply, chooseEvents, hasEventsCapability, readEventList, readIncoming, subscribeFailureOf, subscribeParams, unsubscribeParams } from "./events";

/**
 * 앱의 MCP Events 구독(8b, 2026-11-18 부터 프로젝트의 앱 이벤트 트리거가 갖는다). 모양은 MCP Events 초안(SEP-3415)과 ChatGPT 의 「MCP Events」 문서를 따르고,
 * 받는 길은 웹훅 하나다.
 */

const SECRET = `whsec_${"A".repeat(43)}=`;

describe("MCP Events 구독", () =>
{
    it("events/list 의 이벤트 가운데 웹훅으로 받을 수 있는 것만 선택하고, 이름이 바르지 않거나 모양이 틀린 줄은 버린다", () =>
    {
        const listed = readEventList({
            events: [
                { name: "card.added", description: "카드가 생겼어요.", delivery: ["webhook"], inputSchema: { type: "object" } },
                { name: "card.completed", delivery: ["poll", "webhook"] },
                { name: "card.polled", delivery: ["poll"] },
                { name: "카드 만듦", delivery: ["webhook"] },
                { delivery: ["webhook"] },
                "card.removed",
            ],
            nextCursor: "c2",
        });

        expect(listed).toEqual([{ name: "card.added", description: "카드가 생겼어요." }, { name: "card.completed" }]);
        expect(readEventList({ tools: [] })).toEqual([]);
        expect(readEventList(undefined)).toEqual([]);
    });

    it("서버가 능력에 events(ChatGPT) 나 extensions 의 io.modelcontextprotocol/events(SEP-3415) 를 적어야 구독한다", () =>
    {
        expect(hasEventsCapability({ tools: {}, events: {} })).toBe(true);
        expect(hasEventsCapability({ tools: {}, events: { listChanged: true } })).toBe(true);
        expect(hasEventsCapability({ tools: {}, extensions: { "io.modelcontextprotocol/events": {} } })).toBe(true);
        expect(hasEventsCapability({ tools: {}, extensions: { "io.modelcontextprotocol/ui": {} } })).toBe(false);
        expect(hasEventsCapability({ tools: {}, events: true })).toBe(false);
        expect(hasEventsCapability({ tools: {} })).toBe(false);
        expect(hasEventsCapability(undefined)).toBe(false);
    });

    it("사람이 선택한 이벤트는 앱이 낸 차례대로 겹치지 않게 두고, 앱이 내지 않는 이름이나 빈 선택은 거절한다", () =>
    {
        const listed = [{ name: "card.added" }, { name: "card.completed" }];

        expect(chooseEvents(["card.completed", "card.added", "card.added"], listed)).toEqual({ ok: true, names: ["card.added", "card.completed"] });
        expect(chooseEvents(["card.removed", "card.removed"], listed)).toEqual({ ok: false, reason: "unknown", unknown: ["card.removed"] });
        expect(chooseEvents([], listed)).toEqual({ ok: false, reason: "empty", unknown: [] });
    });

    it("구독의 매개변수는 콜백 주소와 우리가 만든 whsec_ 비밀을 싣고, 지난 이벤트는 받지 않으며(cursor: null) 끝나는 때를 두지 않는다(ttlMs: null)", () =>
    {
        expect(subscribeParams("card.added", "https://os.example/api/apps/sample-todo/events/aes_1", SECRET)).toEqual({
            name: "card.added",
            arguments: {},
            delivery: { mode: "webhook", url: "https://os.example/api/apps/sample-todo/events/aes_1", secret: SECRET },
            cursor: null,
            ttlMs: null,
        });
    });

    it("구독을 끊는 매개변수는 같은 이름 · 인자 · 콜백 주소로 구독을 가리키고 비밀은 싣지 않는다", () =>
    {
        expect(unsubscribeParams("card.added", "https://os.example/cb")).toEqual({ name: "card.added", arguments: {}, delivery: { mode: "webhook", url: "https://os.example/cb" } });
    });

    it("구독을 거절한 JSON-RPC 오류를 이유로 옮긴다. 콜백 확인의 실패는 ChatGPT 의 -32015 와 초안의 -32027 을 함께 받는다", () =>
    {
        expect([-32015, -32027, -32602, -32023, -32024, -32026, -32601, -32603, undefined].map(subscribeFailureOf))
            .toEqual(["callback", "callback", "invalid", "unknown-event", "forbidden", "unsupported", "unsupported", "rejected", "rejected"]);
    });
});

describe("콜백이 받은 것", () =>
{
    it("type 이 verification 인 본문은 확인 요청이고, 받은 challenge 를 그대로 돌려준다", () =>
    {
        expect(readIncoming(JSON.stringify({ type: "verification", challenge: "c-1" }))).toEqual({ kind: "verification", challenge: "c-1" });
        expect(challengeReply("c-1")).toEqual({ challenge: "c-1" });
        expect(readIncoming(JSON.stringify({ type: "verification", challenge: "" }))).toEqual({ kind: "malformed" });
    });

    it("type 이 없는 본문은 이벤트이고 eventId · name · timestamp 를 읽는다. 그 밖의 type(gap · terminated)은 제어 알림이다", () =>
    {
        const body = JSON.stringify({ eventId: "evt_1", name: "card.added", timestamp: "2026-11-05T00:00:00Z", data: { card: { id: "a" } }, cursor: null });

        expect(readIncoming(body)).toEqual({ kind: "event", eventId: "evt_1", name: "card.added", timestamp: "2026-11-05T00:00:00Z" });
        expect(readIncoming(JSON.stringify({ type: "gap", cursor: "c" }))).toEqual({ kind: "control", type: "gap" });
        expect(readIncoming(JSON.stringify({ type: "terminated", error: { code: -32024, message: "x" } }))).toEqual({ kind: "control", type: "terminated" });
    });

    it("JSON 이 아니거나 이벤트의 칸이 빠진 본문은 읽지 않는다", () =>
    {
        expect(readIncoming("not json")).toEqual({ kind: "malformed" });
        expect(readIncoming(JSON.stringify({ eventId: "evt_1", name: "card.added" }))).toEqual({ kind: "malformed" });
        expect(readIncoming(JSON.stringify(["evt_1"]))).toEqual({ kind: "malformed" });
    });
});
