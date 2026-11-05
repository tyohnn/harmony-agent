import { Client, StreamableHTTPClientTransport, type StandardSchemaV1 } from "@modelcontextprotocol/client";
import { MCP_APP_MIME, type AppManifest } from "@os-playground/apps";

import type { KernelConfig } from "./config";

/**
 * 커널이 설치한 앱의 MCP 서버를 부르는 클라이언트(7b-2). 화면 틀 읽기 · 화면이 부른 도구 · 앱 이벤트 구독이 모두 여기를 지난다.
 *
 * ⚠ **프로토콜은 2026-07-28 을 먼저 묻고, 모르는 서버에는 2025-11-25 로 돌아간다.** `@modelcontextprotocol/client` 2.x 의
 *    `versionNegotiation: "auto"` 가 `server/discover` 로 두드리고, 새 서버면 요청마다 `_meta` 를 실어 상태 없이 부르고, 옛 서버면
 *    `initialize` 로 붙는다(`docs/decisions/2026-11-05-원격-앱의-OAuth-와-자격-증명-금고와-MCP-2026-07-28.md`).
 * ⚠ **부를 때마다 붙고 끊는다.** 새 서버는 상태가 없고, 화면 틀과 화면의 도구 호출은 드물다.
 */

/** 모양을 묻지 않고 답을 그대로 받는 결과 틀. SDK 에 없는 메서드(`events/*`)와 능력을 원래 모양대로 읽을 때 쓴다 */
export const anyResult: StandardSchemaV1<unknown, unknown> = { "~standard": { version: 1, vendor: "os-playground", validate: (value: unknown) => ({ value }) } };

export interface AppSession
{
    readonly client: Client;
    /**
     * 서버가 알린 능력을 원래 모양 그대로. 옛 서버는 `initialize` 의 답, 새 서버는 `server/discover` 의 답에서 읽는다.
     *
     * ⚠ SDK 는 능력을 읽을 때 모르는 칸(ChatGPT 방식의 `events`)을 버린다. 그래서 옛 서버는 전송의 첫 답을 엿보고, 새 서버는
     *    `server/discover` 를 한 번 더 물어 결과 틀 없이 받는다(8b 의 우회를 두 시대에 맞춘 것이다).
     */
    readonly capabilities: () => Promise<unknown>;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 앱의 MCP 서버에 붙어 일을 하고 끊는다. 닿지 않으면 SDK 의 오류를 던진다 */
export const withAppClient = async <T>(app: AppManifest, _config: KernelConfig, work: (session: AppSession) => Promise<T>, timeoutMs: number): Promise<T> =>
{
    const client = new Client(
        { name: "os-playground", version: "0.1.0" },
        { capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [MCP_APP_MIME] } } }, versionNegotiation: { mode: "auto" } },
    );
    const transport = new StreamableHTTPClientTransport(new URL(app.server.url));
    let initialized: unknown;

    transport.onmessage = (message) =>
    {
        if (initialized === undefined && "result" in message && isRecord(message.result) && "capabilities" in message.result)
        {
            initialized = message.result.capabilities;
        }
    };

    try
    {
        await client.connect(transport, { timeout: timeoutMs });
    }
    catch (error)
    {
        await client.close().catch(() => undefined);

        throw error;
    }

    const capabilities = async (): Promise<unknown> =>
    {
        if (client.getProtocolEra() !== "modern")
        {
            return initialized ?? client.getServerCapabilities();
        }

        const discovered = await client.request({ method: "server/discover", params: {} }, anyResult, { timeout: timeoutMs });

        return isRecord(discovered) ? discovered.capabilities : undefined;
    };

    try
    {
        return await work({ client, capabilities });
    }
    finally
    {
        await client.close().catch(() => undefined);
    }
};
