#!/usr/bin/env node
// 본보기 앱「할 일 카드」. ChatGPT 와 Claude 에 붙이던 MCP 서버 그대로이고, 우리 창이 주는 것(웹훅 · 읽기 API)을 더 쓴다.
//
//   node examples/sample-app/server.mjs            # 3820 에 뜬다. SAMPLE_APP_PORT 로 바꾼다
//
// | 자리 | 무엇 |
// |---|---|
// | `POST /mcp` | MCP 서버(streamable HTTP, 요청마다 새 서버를 세우는 상태 없는 방식). 도구 아홉과 화면 틀 둘, 그리고 MCP Events(`events.mjs`) |
// | `POST /webhooks` | 창이 보내는 웹훅. 종류를 세고, 차례가 끝나면 읽기 API 로 대화를 가져온다 |
// | `GET /events?session=<번호>` | 받은 웹훅을 종류별로 센 수와 읽은 대화의 요약. 7단계의 완료 조건을 e2e 가 여기서 잰다 |
// | `POST /cards` | 앱 화면이 아닌 곳에서 카드를 만든다(e2e 가 `card.added` 를 내는 자리). 보낸 사건의 답을 기다려 돌려준다 |
// | `GET /subscriptions` | 이 앱을 구독한 콜백(번호 · 이름 · 주소). 비밀은 싣지 않는다 |
// | `GET /origin` | 요청의 `Origin` 머리를 돌려준다. 화면이 제 출처로 요청을 보내는지 e2e 가 여기서 잰다(7b) |
// | `GET /health` | 떠 있는지 |
// | `POST /secure/mcp` · `/oauth/*` | OAuth 로 지켜지는 같은 MCP 서버와 그 시험용 인가 서버(7b-2, `oauth.mjs`). 토큰의 수명은 `SAMPLE_APP_TOKEN_TTL`(초) |
//
// ⚠ 화면 틀은 HTML 하나(`widget.html`)를 두 리소스로 낸다. MCP Apps 의 틀(`text/html;profile=mcp-app`)은 MCP Apps 다리로,
//    ChatGPT 의 틀(`text/html+skybridge`)은 `window.openai` 로 움직이게 `data-api` 를 달리 적는다. 실제 앱은 하나만 골라도 된다.
// ⚠ 카드는 이 프로세스의 메모리에만 있다. 녹취를 재생하면 모델이 만든 카드가 이 서버에 없으므로, 카드를 끝내는 도구는 없는
//    카드를 받으면 그 이름으로 새로 세운다.
// ⚠ `events/*` 는 SDK 에 없어서 SDK 서버에 넘기기 전에 JSON-RPC 를 그대로 읽어 답한다. 능력에는 ChatGPT 문서대로 `events` 를 적는다.
// ⚠ 화면 틀은 7b 의 칸을 함께 적는다. MCP Apps 틀은 `ui.domain`(제 출처) · `ui.csp.connectDomains`(이 서버) · `ui.permissions` 를,
//    ChatGPT 틀은 출처를 적지 않아 창이 앱 번호로 지은 출처를 받는다. 둘 다 `openai/widgetDescription` 을 적는다.
// ⚠ `inspect_file` 은 ChatGPT 의 파일 칸(`openai/fileParams`)을 쓴다. 창이 채운 `download_url` 로 파일을 받아 크기를 센다.
// ⚠ 대화는 모델이 도구 인자로 옮겨 주지 않는다. 창이 도구 호출의 `_meta["os-playground/session"]`(화면이 부를 때)이나 머리
//    `x-os-playground-*`(모델이 부를 때)에 세션 번호 · 범위가 좁은 토큰 · 읽기 API 주소를 실어 주고, 앱이 그것으로 읽는다.
// ⚠ 같은 열쇠로 9단계의 앱 API(`apiUrl` 아래 memory · drive · notify · schedule)를 부른다(`api.mjs`). 무엇을 허용할지는 사람이 설치할
//    때 켠 권한이 정하고, 거절되면 창이 준 해요체 글을 도구의 답으로 그대로 돌려준다.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from "@modelcontextprotocol/sdk/types.js";

import { appApi } from "./api.mjs";
import { createEvents } from "./events.mjs";
import { createOAuth } from "./oauth.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SAMPLE_APP_PORT ?? "3820");
const WIDGET = readFileSync(join(here, "widget.html"), "utf8");

const BOARD_MCP = "ui://sample-todo/board.html";
const BOARD_OPENAI = "ui://sample-todo/board.skybridge.html";
const SELF = `http://127.0.0.1:${PORT}`;
const DESCRIPTION = "할 일 카드 보드예요. 카드의 이름과 끝냈는지가 보여요.";
const FILE = { type: "object", properties: { download_url: { type: "string" }, file_id: { type: "string" }, mime_type: { type: "string" }, file_name: { type: "string" } }, required: ["download_url", "file_id"], additionalProperties: false };
const SESSION_META = "os-playground/session";

const cards = new Map();
const events = createEvents();
const oauth = createOAuth({ origin: `http://127.0.0.1:${PORT}`, tokenTtlSec: Number(process.env.SAMPLE_APP_TOKEN_TTL ?? "3600") });
const sessions = new Map();
let totalWebhooks = 0;

const slug = (title) => title.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 40) || "card";

const board = () => [...cards.values()];

const widgetHtml = (api) => WIDGET.replace("<html lang=\"ko\">", `<html lang="ko" data-api="${api}" data-server="${SELF}">`);

const statsOf = (sessionId) =>
{
    if (!sessions.has(sessionId))
    {
        sessions.set(sessionId, { counts: {}, reads: 0, messageCount: 0, lastUser: null, scope: null });
    }

    return sessions.get(sessionId);
};

/** 읽기 API 로 대화를 가져와 세션의 요약에 남긴다 */
const readConversation = async (grant) =>
{
    const response = await fetch(grant.messagesUrl, { headers: { authorization: `Bearer ${grant.token}` } });

    if (!response.ok)
    {
        return { ok: false, status: response.status };
    }

    const body = await response.json();
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const users = messages.filter((message) => message.role === "user");
    const stats = statsOf(grant.sessionId);

    stats.reads += 1;
    stats.messageCount = messages.length;
    stats.lastUser = users.at(-1)?.text ?? null;
    stats.scope = body.scope ?? null;

    return { ok: true, count: messages.length, lastUser: stats.lastUser, scope: stats.scope };
};

/** 도구 호출에 실려 온 세션의 열쇠. 화면이 부르면 `_meta` 에, 모델이 부르면 머리에 있다 */
const grantOf = (request, extra) =>
{
    const meta = request.params._meta?.[SESSION_META];

    // ⚠ 9단계 전의 창은 apiUrl 을 주지 않는다. 그때는 읽기 API 주소에서 끝의 /messages 를 걷어 낸 자리가 앱 API 의 뿌리다
    const apiOf = (messagesUrl, apiUrl) => (typeof apiUrl === "string" && apiUrl !== "" ? apiUrl : messagesUrl.replace(/\/messages$/, ""));

    if (meta && typeof meta.id === "string" && typeof meta.token === "string" && typeof meta.messagesUrl === "string")
    {
        return { sessionId: meta.id, token: meta.token, messagesUrl: meta.messagesUrl, apiUrl: apiOf(meta.messagesUrl, meta.apiUrl) };
    }

    const headers = extra.requestInfo?.headers ?? {};
    const header = (name) => (Array.isArray(headers[name]) ? headers[name][0] : headers[name]);
    const sessionId = header("x-os-playground-session");
    const token = header("x-os-playground-token");
    const messagesUrl = header("x-os-playground-messages-url");

    return sessionId && token && messagesUrl ? { sessionId, token, messagesUrl, apiUrl: apiOf(messagesUrl, header("x-os-playground-api-url")) } : undefined;
};

const result = (text, structuredContent, meta) => ({
    // ⚠ structuredContent 를 글로도 함께 싣는다(MCP 명세의 뒤 호환 권고). structuredContent 를 넘기지 않는 클라이언트도 읽게 한다
    content: [{ type: "text", text }, { type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
    ...(meta === undefined ? {} : { _meta: meta }),
});

const TOOLS = [
    {
        name: "add_card",
        title: "할 일 카드 만들기",
        description: "Create a to-do card on the user's board and show the board widget.",
        inputSchema: { type: "object", properties: { title: { type: "string", description: "Card title" } }, required: ["title"] },
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        _meta: {
            ui: { resourceUri: BOARD_MCP },
            "openai/outputTemplate": BOARD_OPENAI,
            "openai/widgetAccessible": true,
            "openai/toolInvocation/invoking": "카드를 만드는 중",
            "openai/toolInvocation/invoked": "카드를 만들었어요",
        },
    },
    {
        name: "list_cards",
        title: "할 일 카드 보기",
        description: "Show every card on the user's to-do board in the board widget.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        // ⚠ ChatGPT 의 열쇠만 적었다. MCP Apps 이전에 ChatGPT 용으로 만든 도구가 여기서도 그대로 서는지 본다
        _meta: { "openai/outputTemplate": BOARD_OPENAI, "openai/widgetAccessible": true },
    },
    {
        name: "complete_card",
        title: "할 일 카드 끝내기",
        description: "Mark a card as done.",
        inputSchema: { type: "object", properties: { id: { type: "string" }, title: { type: "string" } }, required: ["id"] },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        _meta: { ui: { visibility: ["model", "app"] }, "openai/widgetAccessible": true },
    },
    ...appApi.tools,
    {
        name: "inspect_file",
        title: "파일 살펴보기",
        description: "Read a file the user uploaded and report its size.",
        inputSchema: { type: "object", $defs: { OpenAIFile: FILE }, properties: { file: { $ref: "#/$defs/OpenAIFile" } }, required: ["file"] },
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        _meta: { "openai/fileParams": ["file"], "openai/widgetAccessible": true },
    },
    {
        name: "read_conversation",
        title: "대화 읽기",
        description: "Read the conversation around this app's tool calls through the host read API.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        // ⚠ 화면만 부른다(MCP Apps 의 visibility). 모델의 도구 목록에는 서지 않는다
        _meta: { ui: { visibility: ["app"] }, "openai/widgetAccessible": true },
    },
];

const call = async (request, extra) =>
{
    const args = request.params.arguments ?? {};

    switch (request.params.name)
    {
        case "add_card":
        {
            const title = String(args.title ?? "").trim() || "이름 없는 카드";
            const card = { id: slug(title), title, done: false };

            cards.set(card.id, card);
            void events.emit("card.added", { card });

            return result(`「${title}」 카드를 만들었어요.`, { cards: board(), added: card }, { "sample-todo/size": cards.size });
        }
        case "list_cards":
            return result(`카드가 ${cards.size}개 있어요.`, { cards: board() });
        case "complete_card":
        {
            const id = String(args.id ?? "");
            const card = { ...(cards.get(id) ?? { id, title: String(args.title ?? id) }), done: true };

            cards.set(id, card);
            void events.emit("card.completed", { card });

            return result(`「${card.title}」 카드를 끝냈어요.`, { card });
        }
        case "inspect_file":
        {
            // ⚠ 주소는 창이 지어 채운 것이다. 모델이나 화면이 지어 넣은 주소였다면 창의 서명이 맞지 않아 받지 못한다
            const file = args.file ?? {};
            const response = typeof file.download_url === "string" ? await fetch(file.download_url) : undefined;

            if (response === undefined || !response.ok)
            {
                return { content: [{ type: "text", text: `파일을 받지 못했어요(${response?.status ?? "주소 없음"}).` }], isError: true };
            }

            const bytes = Buffer.from(await response.arrayBuffer());
            const name = String(file.file_name ?? file.file_id ?? "파일");

            return result(`「${name}」 파일을 읽었어요 · ${bytes.length}바이트`, { name, size: bytes.length, head: bytes.toString("utf8").slice(0, 64) });
        }
        case "read_conversation":
        {
            const grant = grantOf(request, extra);

            if (grant === undefined)
            {
                return { content: [{ type: "text", text: "이 창은 대화를 읽을 열쇠를 주지 않았어요." }], isError: true };
            }

            const read = await readConversation(grant);

            return read.ok
                ? result(`대화에서 메시지 ${read.count}개를 읽었어요.`, read)
                : { content: [{ type: "text", text: `대화를 읽지 못했어요(${read.status}).` }], isError: true };
        }
        default:
        {
            const handled = await appApi.call(request.params.name, args, grantOf(request, extra), board());

            return handled ?? { content: [{ type: "text", text: "모르는 도구예요." }], isError: true };
        }
    }
};

const mcpServer = () =>
{
    const server = new Server({ name: "sample-todo", version: "0.1.0" }, { capabilities: { tools: {}, resources: {}, events: {} } });

    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
    server.setRequestHandler(CallToolRequestSchema, call);
    server.setRequestHandler(ListResourcesRequestSchema, async () => ({
        resources: [
            { uri: BOARD_MCP, name: "board", title: "할 일 카드", mimeType: "text/html;profile=mcp-app" },
            { uri: BOARD_OPENAI, name: "board-skybridge", title: "할 일 카드", mimeType: "text/html+skybridge" },
        ],
    }));
    server.setRequestHandler(ReadResourceRequestSchema, async (request) =>
    {
        const modes = { availableDisplayModes: ["inline", "fullscreen", "pip"] };

        switch (request.params.uri)
        {
            case BOARD_MCP:
                return {
                    contents: [{
                        uri: BOARD_MCP,
                        mimeType: "text/html;profile=mcp-app",
                        text: widgetHtml("mcp"),
                        _meta: {
                            ui: { prefersBorder: true, domain: "https://sample-todo.example.com", csp: { connectDomains: [SELF] }, permissions: { clipboardWrite: {} } },
                            "openai/ui": modes,
                            "openai/widgetDescription": DESCRIPTION,
                        },
                    }],
                };
            case BOARD_OPENAI:
                return {
                    contents: [{
                        uri: BOARD_OPENAI,
                        mimeType: "text/html+skybridge",
                        text: widgetHtml("openai"),
                        _meta: { "openai/widgetPrefersBorder": true, "openai/widgetCSP": { connect_domains: [SELF], resource_domains: [] }, "openai/ui": modes, "openai/widgetDescription": DESCRIPTION },
                    }],
                };
            default:
                throw new Error(`없는 리소스예요: ${request.params.uri}`);
        }
    });

    return server;
};

const readText = async (request) =>
{
    const chunks = [];

    for await (const chunk of request)
    {
        chunks.push(chunk);
    }

    return Buffer.concat(chunks).toString("utf8");
};

const readBody = async (request) =>
{
    const text = await readText(request);

    return text === "" ? undefined : JSON.parse(text);
};

const json = (response, status, body) =>
{
    response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(body));
};

/** 웹훅. 종류를 세고, 차례가 끝나면 읽기 API 로 대화를 가져온다. 대화의 내용은 웹훅에 없다 */
const webhook = async (request, response) =>
{
    const payload = await readBody(request);
    const token = request.headers["x-os-playground-token"];

    if (typeof payload?.type !== "string" || typeof payload?.session_id !== "string")
    {
        json(response, 400, { error: "웹훅의 모양이 맞지 않아요." });

        return;
    }

    const stats = statsOf(payload.session_id);

    totalWebhooks += 1;
    stats.counts[payload.type] = (stats.counts[payload.type] ?? 0) + 1;
    json(response, 202, { ok: true });

    if (payload.type === "session.turn_finished" && typeof token === "string" && typeof payload.messages_url === "string")
    {
        await readConversation({ sessionId: payload.session_id, token, messagesUrl: payload.messages_url }).catch(() => undefined);
    }
};

/** MCP 요청 하나. `events/*` 는 SDK 에 없어서 먼저 읽어 답하고, 나머지는 요청마다 세운 SDK 서버가 답한다 */
const serveMcp = async (request, response, body) =>
{
    const answer = typeof body?.method === "string" && body.method.startsWith("events/") ? await events.handle(body.method, body.params) : undefined;

    if (answer !== undefined)
    {
        json(response, 200, { jsonrpc: "2.0", id: body.id, ...answer });

        return;
    }

    const server = mcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });

    response.on("close", () =>
    {
        void transport.close();
        void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
};

/** OAuth 모듈이 돌려준 답을 보낸다 */
const sendAnswer = (response, answer) =>
{
    if (answer.html !== undefined)
    {
        response.writeHead(answer.status, { "content-type": "text/html; charset=utf-8", ...(answer.headers ?? {}) });
        response.end(answer.html);

        return;
    }

    if (answer.body === undefined)
    {
        response.writeHead(answer.status, answer.headers ?? {});
        response.end();

        return;
    }

    response.writeHead(answer.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(answer.headers ?? {}) });
    response.end(JSON.stringify(answer.body));
};

const httpServer = createServer(async (request, response) =>
{
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);

    try
    {
        if (url.pathname === "/mcp" && request.method === "POST")
        {
            await serveMcp(request, response, await readBody(request));

            return;
        }

        if (url.pathname === "/secure/mcp" && request.method === "POST")
        {
            const body = await readBody(request);
            const blocked = oauth.guard(request, body);

            if (blocked !== undefined)
            {
                sendAnswer(response, blocked);

                return;
            }

            await serveMcp(request, response, body);

            return;
        }

        const answered = await oauth.handle(url, request, () => readText(request));

        if (answered !== undefined)
        {
            sendAnswer(response, answered);

            return;
        }

        if (url.pathname === "/mcp" || url.pathname === "/secure/mcp")
        {
            json(response, 405, { error: "POST 로만 받아요." });

            return;
        }

        if (url.pathname === "/webhooks" && request.method === "POST")
        {
            await webhook(request, response);

            return;
        }

        if (url.pathname === "/events" && request.method === "GET")
        {
            const session = url.searchParams.get("session");

            json(response, 200, session === null ? { total: totalWebhooks, sessions: Object.fromEntries(sessions) } : { total: totalWebhooks, ...statsOf(session) });

            return;
        }

        if (url.pathname === "/cards" && request.method === "POST")
        {
            const input = await readBody(request);
            const title = String(input?.title ?? "").trim() || "이름 없는 카드";
            const card = { id: slug(title), title, done: false };

            cards.set(card.id, card);
            json(response, 201, { card, deliveries: await events.emit("card.added", { card }) });

            return;
        }

        if (url.pathname === "/subscriptions" && request.method === "GET")
        {
            json(response, 200, { subscriptions: events.list(), delivered: events.delivered });

            return;
        }

        if (url.pathname === "/origin" && request.method === "GET")
        {
            response.writeHead(200, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
            response.end(JSON.stringify({ origin: request.headers.origin ?? null }));

            return;
        }

        if (url.pathname === "/health")
        {
            json(response, 200, { ok: true });

            return;
        }

        json(response, 404, { error: "없는 자리예요." });
    }
    catch (error)
    {
        if (!response.headersSent)
        {
            json(response, 500, { error: error instanceof Error ? error.message : String(error) });
        }
    }
});

httpServer.listen(PORT, "127.0.0.1", () =>
{
    console.log(`[sample-app] http://127.0.0.1:${PORT}/mcp`);
});
