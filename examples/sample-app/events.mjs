// 본보기 앱의 MCP Events(8b). 카드가 생기거나 끝나면 구독한 호스트에 이벤트를 서명해 보낸다.
//
// 모양은 MCP Events 초안(SEP-3415)과 ChatGPT 의 「MCP Events」 문서를 따르고, 받는 경로는 웹훅 하나다. ChatGPT 에 붙일 때와 같은 서버가
// 우리 셸에서도 그대로 실행된다.
//
// | 메서드 | 하는 일 |
// |---|---|
// | `events/list` | 이벤트 둘(`card.added` · `card.completed`)과 그 인자 · 자료의 모양 |
// | `events/subscribe` | 콜백 주소와 `whsec_` 비밀을 받는다. 콜백에 한 번만 쓰는 challenge 를 서명해 보내 확인한 뒤 구독을 둔다 |
// | `events/unsubscribe` | 같은 이름 · 인자 · 콜백 주소의 구독을 뗀다. 없어도 성공으로 답한다 |
//
// ⚠ 구독은 이 프로세스의 메모리에만 있다. 실제 앱은 구독을 저장해 서버가 다시 떠도 이어 보내야 한다(ChatGPT 문서의 요구).
// ⚠ 콜백 주소는 http 도 받는다. 본보기 앱은 로컬의 셸(127.0.0.1)에 보내기 때문이다. 실제 앱은 https 만 받고 사설 주소와 되돌려 보내기를 막는다.
// ⚠ 구독 번호는 (주체, 콜백 주소, 이름, 인자)로 정해진다. 로그인이 없는 본보기 앱이라 주체는 하나(`anonymous`)다.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

const PREFIX = "whsec_";
const TIMEOUT_MS = 5_000;
const RETRIES = [0, 500, 1_000];

export const EVENTS = [
    {
        name: "card.added",
        description: "할 일 카드가 새로 생겼어요.",
        delivery: ["webhook"],
        inputSchema: { type: "object", properties: {} },
        payloadSchema: { type: "object", properties: { card: { type: "object", properties: { id: { type: "string" }, title: { type: "string" }, done: { type: "boolean" } } } } },
    },
    {
        name: "card.completed",
        description: "할 일 카드를 끝냈어요.",
        delivery: ["webhook"],
        inputSchema: { type: "object", properties: {} },
        payloadSchema: { type: "object", properties: { card: { type: "object" } } },
    },
];

const rpcError = (code, message, data) => ({ error: { code, message, ...(data === undefined ? {} : { data }) } });

const keyOf = (secret) => Buffer.from(secret.slice(PREFIX.length), "base64");

/** Standard Webhooks 의 헤더 셋과 이 구독의 번호. 보낼 때마다 시각과 서명을 새로 짓고, 다시 보내도 번호는 같다 */
const headersFor = (subscription, webhookId, body) =>
{
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", keyOf(subscription.secret)).update(`${webhookId}.${timestamp}.${body}`).digest("base64");

    return {
        "content-type": "application/json",
        "webhook-id": webhookId,
        "webhook-timestamp": timestamp,
        "webhook-signature": `v1,${signature}`,
        "x-mcp-subscription-id": subscription.id,
    };
};

const validSecret = (secret) =>
{
    if (typeof secret !== "string" || !secret.startsWith(PREFIX))
    {
        return false;
    }

    const length = keyOf(secret).length;

    return length >= 24 && length <= 64;
};

const canonical = (value) =>
    Array.isArray(value)
        ? `[${value.map(canonical).join(",")}]`
        : value !== null && typeof value === "object"
            ? `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`
            : JSON.stringify(value);

const subscriptionId = (url, name, args) => `sub_${createHash("sha256").update(canonical({ principal: "anonymous", url, name, args })).digest("hex").slice(0, 24)}`;

const sameText = (left, right) =>
{
    const a = Buffer.from(String(left));
    const b = Buffer.from(String(right));

    return a.length === b.length && timingSafeEqual(a, b);
};

const reasonOf = (error) => (error?.name === "TimeoutError" ? "timeout" : "connection_refused");

export const createEvents = () =>
{
    const subscriptions = new Map();
    const delivered = [];

    /** 콜백을 확인한다. 실패하면 그 이유를 돌려준다 */
    const verify = async (subscription) =>
    {
        const challenge = randomBytes(24).toString("base64url");
        const body = JSON.stringify({ type: "verification", challenge });

        try
        {
            const response = await fetch(subscription.url, { method: "POST", redirect: "manual", headers: headersFor(subscription, `msg_verification_${randomUUID()}`, body), body, signal: AbortSignal.timeout(TIMEOUT_MS) });

            if (!response.ok)
            {
                return response.status >= 500 ? "http_5xx" : "http_4xx";
            }

            const reply = await response.json().catch(() => null);

            return reply !== null && typeof reply.challenge === "string" && sameText(reply.challenge, challenge) ? undefined : "challenge_failed";
        }
        catch (error)
        {
            return reasonOf(error);
        }
    };

    const subscribe = async (params) =>
    {
        const event = EVENTS.find((item) => item.name === params?.name);
        const delivery = params?.delivery ?? {};
        const args = params?.arguments ?? {};

        if (event === undefined)
        {
            return rpcError(-32023, "없는 이벤트예요.", { kind: "event" });
        }

        if (delivery.mode !== "webhook" || typeof delivery.url !== "string" || !/^https?:\/\//.test(delivery.url) || !validSecret(delivery.secret))
        {
            return rpcError(-32602, "콜백 주소나 비밀이 맞지 않아요.");
        }

        const subscription = { id: subscriptionId(delivery.url, event.name, args), name: event.name, url: delivery.url, secret: delivery.secret, args };
        const failed = await verify(subscription);

        if (failed !== undefined)
        {
            // ⚠ ChatGPT 문서의 번호(-32015)로 답한다. SEP-3415 의 임시 번호는 -32027 이다
            return rpcError(-32015, "콜백을 확인하지 못했어요.", { reason: failed });
        }

        subscriptions.set(subscription.id, subscription);

        return { result: { id: subscription.id, refreshBefore: null, cursor: null, truncated: false } };
    };

    const unsubscribe = (params) =>
    {
        subscriptions.delete(subscriptionId(params?.delivery?.url, params?.name, params?.arguments ?? {}));

        return { result: {} };
    };

    /** `events/*` 의 JSON-RPC 요청 하나에 답한다. 모르는 메서드면 `undefined` 다 */
    const handle = async (method, params) =>
    {
        switch (method)
        {
            case "events/list":
                return { result: { events: EVENTS } };
            case "events/subscribe":
                return subscribe(params);
            case "events/unsubscribe":
                return unsubscribe(params);
            default:
                return undefined;
        }
    };

    /** 한 구독에 이벤트 하나를 보낸다. 닿지 않거나 5xx 면 같은 번호로 다시 보내고, 410 · 413 과 그 밖의 4xx 는 다시 보내지 않는다 */
    const deliver = async (subscription, event, body) =>
    {
        let status = 0;

        for (const wait of RETRIES)
        {
            await new Promise((resolve) => setTimeout(resolve, wait));

            try
            {
                status = (await fetch(subscription.url, { method: "POST", redirect: "manual", headers: headersFor(subscription, event.eventId, body), body, signal: AbortSignal.timeout(TIMEOUT_MS) })).status;
            }
            catch
            {
                status = 0;
            }

            if (status !== 0 && status < 500)
            {
                break;
            }
        }

        if (status === 410)
        {
            subscriptions.delete(subscription.id);
        }

        delivered.push({ subscription: subscription.id, name: event.name, eventId: event.eventId, status });

        return { subscription: subscription.id, status };
    };

    /** 이벤트를 낸다. 그 이름을 구독한 곳마다 보내고, 모두 끝나면 받은 상태를 돌려준다 */
    const emit = async (name, data) =>
    {
        const event = { eventId: `evt_${randomUUID()}`, name, timestamp: new Date().toISOString(), data, cursor: null };
        const body = JSON.stringify(event);

        return Promise.all([...subscriptions.values()].filter((subscription) => subscription.name === name).map((subscription) => deliver(subscription, event, body)));
    };

    /** 구독의 목록. 비밀은 담지 않는다 */
    const list = () => [...subscriptions.values()].map(({ id, name, url }) => ({ id, name, url }));

    return { handle, emit, list, delivered };
};
