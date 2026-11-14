import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { memoryStore } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { localConfig, type KernelConfig } from "./config";
import { withAppClient } from "./mcp-client";

/**
 * 앱 서버의 MCP 클라이언트가 2026-07-28 을 먼저 묻고 옛 서버로 돌아가는지(7b-2). 옛 서버는 SDK 1.x 의 상태 없는 서버이고, 새 서버는
 * SDK 2.x 의 `createMcpHandler`(두 시대를 함께 받는다)다. 둘 다 ChatGPT 방식의 능력 `events` 를 적는다.
 */
let root = "";
let base = "";
let http: HttpServer;
let config: KernelConfig;
const seen: Array<{ readonly path: string; readonly version?: string; readonly method?: string; readonly meta: boolean }> = [];

const textOf = async (request: IncomingMessage): Promise<string> =>
{
    const chunks: Array<Buffer> = [];

    for await (const chunk of request)
    {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }

    return Buffer.concat(chunks).toString("utf8");
};

const modern = createMcpHandler(() =>
{
    const server = new McpServer({ name: "modern", version: "0" }, { capabilities: { tools: {}, events: {} } as never });

    server.registerTool("ping", { description: "ping" }, async () => ({ content: [{ type: "text", text: "pong" }] }));

    return server;
});

const legacy = async (request: IncomingMessage, response: ServerResponse, body: unknown): Promise<void> =>
{
    const server = new Server({ name: "legacy", version: "0" }, { capabilities: { tools: {}, events: {} } as never });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });

    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: "ping", inputSchema: { type: "object" } }] }));
    response.on("close", () =>
    {
        void transport.close();
        void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-mcp-client-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    http = createServer((request, response) =>
    {
        const work = async (): Promise<void> =>
        {
            const text = await textOf(request);
            const body: unknown = text === "" ? undefined : JSON.parse(text);
            const parsed = typeof body === "object" && body !== null ? (body as { method?: unknown; params?: { _meta?: unknown } }) : {};
            const header = request.headers["mcp-protocol-version"];

            seen.push({ path: request.url ?? "", ...(typeof header === "string" ? { version: header } : {}), ...(typeof parsed.method === "string" ? { method: parsed.method } : {}), meta: parsed.params?._meta !== undefined });

            if (request.url === "/legacy")
            {
                await legacy(request, response, body);

                return;
            }

            const answer = await modern.fetch(new Request(`${base}${request.url ?? ""}`, { method: request.method ?? "POST", headers: Object.entries(request.headers).flatMap(([name, value]) => (typeof value === "string" ? [[name, value] as [string, string]] : [])), ...(request.method === "POST" ? { body: text } : {}) }));

            response.writeHead(answer.status, Object.fromEntries(answer.headers.entries())).end(await answer.text());
        };

        void work().catch((error: unknown) => response.writeHead(500).end(String(error)));
    });
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

beforeEach(() =>
{
    config = { ...localConfig({ PATH: process.env.PATH }, root), store: memoryStore() };
    seen.length = 0;
});

afterAll(async () =>
{
    await modern.close();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
});

const manifest = (path: string) => ({ id: "era-app", name: "시대 앱", server: { url: `${base}${path}` }, permissions: [] });

describe("앱 서버의 MCP 클라이언트", () =>
{
    it("2026-07-28 서버와는 server/discover 로 시대를 정하고, initialize 없이 요청마다 _meta 와 MCP-Protocol-Version 을 싣는다", async () =>
    {
        const tools = await withAppClient(manifest("/modern"), config, async ({ client }) => (await client.listTools()).tools.map((tool) => tool.name), 5_000);

        expect(tools).toEqual(["ping"]);
        expect(seen.map((request) => request.method)).toEqual(["server/discover", "tools/list"]);
        expect(seen.every((request) => request.version === "2026-07-28" && request.meta)).toBe(true);
    });

    it("2025-11-25 서버에는 server/discover 가 통하지 않으면 initialize 로 돌아가 같은 도구를 호출한다", async () =>
    {
        const tools = await withAppClient(manifest("/legacy"), config, async ({ client }) => (await client.listTools()).tools.map((tool) => tool.name), 5_000);

        expect(tools).toEqual(["ping"]);
        expect(seen.map((request) => request.method)).toEqual(expect.arrayContaining(["server/discover", "initialize", "tools/list"]));
        expect(seen.find((request) => request.method === "tools/list")?.version).toBe("2025-11-25");
    });

    it("SDK 가 버리는 능력(ChatGPT 방식의 events)을 옛 서버는 initialize 의 답에서, 새 서버는 server/discover 의 답에서 원래 모양대로 읽는다", async () =>
    {
        const legacyCapabilities = await withAppClient(manifest("/legacy"), config, async ({ capabilities }) => capabilities(), 5_000);
        const modernCapabilities = await withAppClient(manifest("/modern"), config, async ({ client, capabilities }) => ({ raw: await capabilities(), sdk: client.getServerCapabilities() }), 5_000);

        expect(legacyCapabilities).toMatchObject({ tools: {}, events: {} });
        expect(modernCapabilities.raw).toMatchObject({ events: {} });
        expect(modernCapabilities.sdk).not.toHaveProperty("events");
    });
});
