import { describe, expect, it } from "vitest";

import { appEventWake, callbackPath, challengeReply, chooseEvents, hasEventsCapability, readEventList, readIncoming, subscribeFailureOf, subscribeParams, unsubscribeParams, type AppSubscription } from "./events";

/**
 * 앱이 배포를 실행하는 MCP Events 구독(8b). 모양은 MCP Events 초안(SEP-3415)과 ChatGPT 의 「MCP Events」 문서를 따르고,
 * 받는 경로는 웹훅 하나다.
 */

const SECRET = `whsec_${"A".repeat(43)}=`;

const subscription: AppSubscription = {
    id: "aes_1",
    tenantId: "t",
    appId: "sample-todo",
    deploymentId: "d1",
    eventNames: ["card.added"],
    secret: SECRET,
    status: "active",
    createdAt: "2026-11-05T00:00:00.000Z",
    updatedAt: "2026-11-05T00:00:00.000Z",
};

const app = { name: "할 일 카드" };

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

    it("구독의 매개변수는 콜백 주소와 우리가 만든 whsec_ 비밀을 담고, 지난 이벤트는 받지 않으며(cursor: null) 끝나는 때를 두지 않는다(ttlMs: null)", () =>
    {
        expect(subscribeParams("card.added", "https://os.example/api/apps/sample-todo/events/aes_1", SECRET)).toEqual({
            name: "card.added",
            arguments: {},
            delivery: { mode: "webhook", url: "https://os.example/api/apps/sample-todo/events/aes_1", secret: SECRET },
            cursor: null,
            ttlMs: null,
        });
    });

    it("구독을 끊는 매개변수는 같은 이름 · 인자 · 콜백 주소로 구독을 가리키고 비밀은 담지 않는다", () =>
    {
        expect(unsubscribeParams("card.added", "https://os.example/cb")).toEqual({ name: "card.added", arguments: {}, delivery: { mode: "webhook", url: "https://os.example/cb" } });
    });

    it("콜백 주소의 경로는 앱 번호와 구독 번호로 서고, 번호의 글자는 주소에 맞게 바꿔 적는다", () =>
    {
        expect(callbackPath("sample-todo", "aes_1")).toBe("/api/apps/sample-todo/events/aes_1");
        expect(callbackPath("sample-todo", "a/b?c")).toBe("/api/apps/sample-todo/events/a%2Fb%3Fc");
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

describe("이벤트를 실행하기로 옮기기", () =>
{
    it("구독한 이름의 이벤트는 그 배포를 실행하고, 배포가 웹훅에 선택한 대로 새 세션을 열거나 마지막 세션을 잇는다", () =>
    {
        expect(appEventWake(subscription, { webhookId: "evt_1", name: "card.added" }, { hookTarget: "new_session", initialMessage: "카드를 정리해 줘" }, app))
            .toMatchObject({ deploymentId: "d1", target: "new_session" });
        expect(appEventWake(subscription, { webhookId: "evt_1", name: "card.added" }, { hookTarget: "latest_session", initialMessage: "카드를 정리해 줘" }, app))
            .toMatchObject({ deploymentId: "d1", target: "latest_session" });
    });

    it("말은 배포의 초기 메시지이고, 없으면 앱과 이벤트의 이름으로 짓는다. 이벤트의 data 는 말에 넣지 않는다(지시가 아니라 자료라 파일로 붙인다)", () =>
    {
        expect(appEventWake(subscription, { webhookId: "evt_1", name: "card.added" }, { hookTarget: "new_session", initialMessage: "  카드를 정리해 줘 " }, app)?.text).toBe("카드를 정리해 줘");
        expect(appEventWake(subscription, { webhookId: "evt_1", name: "card.added" }, { hookTarget: "new_session", initialMessage: " " }, app)?.text)
            .toBe("할 일 카드 앱에서 card.added 이벤트가 왔어요. 붙인 파일을 읽고 무엇을 할지 정해 주세요.");
    });

    it("구독하지 않은 이름의 이벤트는 실행하지 않는다", () =>
    {
        expect(appEventWake(subscription, { webhookId: "evt_1", name: "card.completed" }, { hookTarget: "new_session" }, app)).toBeUndefined();
    });

    it("앱에 구독을 보내는 중(pending)인 구독은 확인 요청에만 답하고 이벤트로 실행하지 않는다", () =>
    {
        expect(appEventWake({ ...subscription, status: "pending" }, { webhookId: "evt_1", name: "card.added" }, { hookTarget: "new_session" }, app)).toBeUndefined();
    });

    it("실행의 이벤트 번호는 앱 번호를 앞에 붙인 webhook-id 라서, 같은 배포에 들어오는 웹훅의 이벤트 번호와 겹치지 않는다", () =>
    {
        expect(appEventWake(subscription, { webhookId: "evt_1", name: "card.added" }, { hookTarget: "new_session" }, app)?.eventId).toBe("sample-todo/evt_1");
    });

    it("실행에는 어느 구독의 어느 앱 · 어느 이벤트가 실행했는지를 남긴다", () =>
    {
        expect(appEventWake(subscription, { webhookId: "evt_1", name: "card.added" }, { hookTarget: "new_session" }, app)?.source)
            .toEqual({ type: "app_event", appId: "sample-todo", appName: "할 일 카드", event: "card.added", subscriptionId: "aes_1" });
    });
});
