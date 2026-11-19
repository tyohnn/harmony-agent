import { ProtocolError } from "@modelcontextprotocol/client";
import { hasEventsCapability, readEventList, subscribeFailureOf, type AppManifest, type ListedEvent, type SubscribeFailure } from "@os-playground/apps";

import { type KernelConfig } from "./config";
import { anyResult, withAppClient } from "./mcp-client";

/**
 * 앱 서버의 MCP Events 를 호출하는 클라이언트(8b). 프로젝트의 앱 이벤트 트리거(`trigger-app-events.ts`)가 구독을 신청하고 뗄 때 쓴다.
 *
 * ⚠ **MCP TS SDK 에는 `events/*` 메서드가 없다.** 같은 streamable HTTP 클라이언트로 JSON-RPC 요청을 그대로 보내고, 답은 모양을 묻지 않는
 *    결과 프레임(`anyResult`)으로 받아 도메인(`readEventList`)이 읽는다. 2026-07-28 서버에는 SDK 가 요청마다 `_meta` 를 싣는다(`mcp-client.ts`).
 * ⚠ **SDK 는 능력을 읽을 때 모르는 칸을 버린다.** ChatGPT 방식의 `capabilities.events` 가 사라지므로, 옛 서버는 `initialize` 의 첫 답을,
 *    새 서버는 `server/discover` 의 답을 원래 모양 그대로 읽는다(`AppSession.capabilities`).
 */
const TIMEOUT_MS = 15_000;
const MAX_PAGES = 10;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

export interface EventsClient
{
    readonly capable: boolean;
    readonly request: (method: string, params: Readonly<Record<string, unknown>>) => Promise<unknown>;
}

export const withEvents = async <T>(app: AppManifest, config: KernelConfig, work: (events: EventsClient) => Promise<T>): Promise<T> =>
    withAppClient(app, config, async (session) => work({
        capable: hasEventsCapability(await session.capabilities()),
        request: async (method, params) => session.client.request({ method, params: { ...params } }, anyResult, { timeout: TIMEOUT_MS }),
    }), TIMEOUT_MS);

/** 앱 서버가 거절한 JSON-RPC 오류는 그 이유로, 닿지 않거나 늦거나 인증에서 막힌 것은 `unreachable` 로 옮긴다 */
export const failureOf = (error: unknown): SubscribeFailure | "unreachable" => (error instanceof ProtocolError ? subscribeFailureOf(error.code) : "unreachable");

/** `events/list` 를 끝까지 읽는다. 쪽수가 너무 많으면 앞의 열 쪽만 읽는다 */
export const listAll = async (events: EventsClient): Promise<ReadonlyArray<ListedEvent>> =>
{
    const listed: Array<ListedEvent> = [];
    let cursor: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1)
    {
        const result = await events.request("events/list", cursor === undefined ? {} : { cursor });

        listed.push(...readEventList(result));
        cursor = isRecord(result) && typeof result.nextCursor === "string" && result.nextCursor !== "" ? result.nextCursor : undefined;

        if (cursor === undefined)
        {
            break;
        }
    }

    return listed;
};

/** 앱 서버가 낸 이벤트. 이벤트를 내지 않는 서버는 `unsupported`, 닿지 않으면 `unreachable` 이다 */
export const appEvents = async (app: AppManifest, config: KernelConfig): Promise<{ readonly ok: true; readonly value: ReadonlyArray<ListedEvent> } | { readonly ok: false; readonly reason: SubscribeFailure | "unreachable" }> =>
    withEvents(app, config, async (events) => (events.capable ? { ok: true as const, value: await listAll(events) } : { ok: false as const, reason: "unsupported" as const }))
        .catch((error: unknown) => ({ ok: false as const, reason: failureOf(error) }));
