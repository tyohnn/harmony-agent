#!/usr/bin/env node
// 본보기 앱「할 일 카드」. ChatGPT 와 Claude 에 붙이던 MCP 서버 그대로이고, 우리 셸이 주는 것(웹훅 · 읽기 API)을 더 쓴다.
//
//   node examples/sample-app/server.mjs            # 3820 에서 실행된다. SAMPLE_APP_PORT 로 바꾼다
//
// | 경로 | 무엇 |
// |---|---|
// | `POST /mcp` | MCP 서버(SDK 2.x 의 `createMcpHandler`, 요청마다 새 서버를 세우는 상태 없는 방식). 2026-07-28 과 2025-11-25 이하를 함께 받는다. 도구 열과 화면 프레임 둘, 그리고 MCP Events(`events.mjs`) |
// | `POST /webhooks` | 셸이 보내는 웹훅. 종류를 세고, 턴이 끝나면 읽기 API 로 대화를 가져온다 |
// | `GET /events?session=<번호>` | 받은 웹훅을 종류별로 센 수와 읽은 대화의 요약. 7단계의 완료 조건을 e2e 가 여기서 확인한다 |
// | `POST /cards` | 앱 화면이 아닌 곳에서 카드를 만든다(e2e 가 `card.added` 를 내는 곳). 보낸 이벤트의 답을 기다려 돌려준다 |
// | `GET /subscriptions` | 이 앱을 구독한 콜백(번호 · 이름 · 주소). 비밀은 담지 않는다 |
// | `GET /origin` | 요청의 `Origin` 헤더를 돌려준다. 화면이 제 출처로 요청을 보내는지 e2e 가 여기서 확인한다(7b) |
// | `GET /protocols` | MCP 요청마다 SDK 가 선택한 시대(`modern` 은 2026-07-28, `legacy` 는 2025-11-25 이하)를 센 수와 `MCP-Protocol-Version` 헤더의 버전. 커널이 2026-07-28 로 붙는지 e2e 가 여기서 확인한다 |
// | `GET /manifest.json` | 이 앱의 매니페스트. 드라이브의 링크(`https://*.sample-todo.example.com/*`)를 `open_link` 로, PDF 파일(`application/pdf`)을 `open_file` 로 여는 `opens` 를 적는다(2026-11-06) |
// | `GET /health` | 떠 있는지 |
// | `POST /mixed/mcp` | 같은 MCP 서버를 섞인 인증(ChatGPT 의 `securitySchemes`)으로 한 세트 더. 토큰 없이도 열리고 도구마다 인증을 적는다(`chatgpt.mjs`) |
// | `GET /hints` | 화면이 호출한 도구에 담겨 온 힌트(`openai/subject` · `openai/session` · `openai/organization` · `openai/userLocation`) |
// | `POST /secure/mcp` · `/oauth/*` | OAuth 로 지켜지는 같은 MCP 서버와 그 시험용 인가 서버(7b-2, `oauth.mjs`), 에이전트의 계정과 권한 화면(`/secure/agents`, `agents.mjs`). 토큰의 수명은 `SAMPLE_APP_TOKEN_TTL`(초) |
//
// ⚠ 화면 프레임은 HTML 하나(`widget.html`)를 두 리소스로 낸다. MCP Apps 의 프레임(`text/html;profile=mcp-app`)은 MCP Apps 다리로,
//    ChatGPT 의 프레임(`text/html+skybridge`)은 `window.openai` 로 움직이게 `data-api` 를 달리 적는다. 실제 앱은 하나만 선택해도 된다.
// ⚠ 카드는 이 프로세스의 메모리에만 있다. 녹화를 재생하면 모델이 만든 카드가 이 서버에 없으므로, 카드를 끝내는 도구는 없는
//    카드를 받으면 그 이름으로 새로 세운다.
// ⚠ **2026-07-28 을 먼저 받고 옛 클라이언트도 받는다.** `createMcpHandler` 가 요청마다 시대를 선택한다. 요청의 `_meta` 에 버전이 담겨 오면
//    2026-07-28 로, `initialize` 로 붙는 옛 클라이언트(클로드 코드의 모델 경로 등)면 2025-11-25 이하의 상태 없는 경로로 답한다. 두 시대가 같은
//    서버 공장(`mcpServer`)을 쓰므로 도구와 화면 프레임이 어긋나지 않는다.
// ⚠ `events/*` 는 MCP 명세에 없는 메서드라 SDK 의 사용자 정의 메서드(`setRequestHandler` 의 세 인자 꼴)로 건다. 그래야 2026-07-28 의 답에
//    SDK 가 `resultType` 을 찍는다. 그 칸이 없으면 SDK 2.x 클라이언트가 답을 받지 않는다. 능력에는 ChatGPT 문서대로 `events` 를 적고,
//    SDK 2.x 서버는 모르는 칸인 `events` 도 `server/discover` 와 `initialize` 의 답에 그대로 담는다.
// ⚠ 화면 프레임은 7b 의 칸을 함께 적는다. MCP Apps 프레임은 `ui.domain`(제 출처) · `ui.csp.connectDomains`(이 서버) · `ui.permissions` 를,
//    ChatGPT 프레임은 출처를 적지 않아 셸이 앱 번호로 지은 출처를 받는다. 둘 다 `openai/widgetDescription` 을 적는다.
// ⚠ `open_link` 는 드라이브의 링크를 이 앱의 화면으로 연다(2026-11-06). 셸이 `{ url }` 을 넘기고, 앱은 그 주소를 카드로 세운 보드를 돌려준다.
// ⚠ `inspect_file` 은 ChatGPT 의 파일 칸(`openai/fileParams`)을 쓴다. 셸이 채운 `download_url` 로 파일을 받아 크기를 센다.
// ⚠ 대화는 모델이 도구 인자로 옮겨 주지 않는다. 셸이 도구 호출의 `_meta["os-playground/session"]`(화면이 호출할 때)이나 헤더
//    `x-os-playground-*`(모델이 호출할 때)에 세션 번호 · 범위가 좁은 토큰 · 읽기 API 주소를 담아 주고, 앱이 그것으로 읽는다.
// ⚠ 같은 키로 9단계의 앱 API(`apiUrl` 아래 memory · drive · notify · schedule)를 호출한다(`api.mjs`). 무엇을 허용할지는 사람이 설치할
//    때 켠 권한이 정하고, 거절되면 셸이 준 해요체 문구를 도구의 답으로 그대로 돌려준다.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createMcpHandler, ProtocolError, ResourceNotFoundError, Server } from "@modelcontextprotocol/server";

import { appApi } from "./api.mjs";
import { chatgptCall, hints, placeOf, toolsFor } from "./chatgpt.mjs";
import { parseJson, serveFetch } from "./bridge.mjs";
import { createEvents } from "./events.mjs";
import { createOAuth } from "./oauth.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SAMPLE_APP_PORT ?? "3820");
const WIDGET = readFileSync(join(here, "widget.html"), "utf8");

const BOARD_MCP = "ui://sample-todo/board.html";
const BOARD_OPENAI = "ui://sample-todo/board.skybridge.html";
const SELF = `http://127.0.0.1:${PORT}`;
/** 화면이 openExternal 로 바로 여는 곳(되돌아올 곳이 붙는다). 앱의 제 사이트라는 뜻이다 */
const REDIRECT = "https://sample-todo.example.com";
const DESCRIPTION = "할 일 카드 보드예요. 카드의 이름과 끝냈는지가 보여요.";
/** 이 앱의 매니페스트(`GET /manifest.json`). 설치하는 쪽은 이것을 그대로 붙여 넣는다 */
const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SELF}/mcp` },
    webhook: { url: `${SELF}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read", "memory.read", "memory.write", "drive.read", "drive.write", "notify", "schedule", "drive.open"],
    opens: [{ urls: ["https://*.sample-todo.example.com/*"], tool: "open_link" }, { mediaTypes: ["application/pdf"], tool: "open_file" }],
};
const FILE = { type: "object", properties: { download_url: { type: "string" }, file_id: { type: "string" }, mime_type: { type: "string" }, file_name: { type: "string" } }, required: ["download_url", "file_id"], additionalProperties: false };
const SESSION_META = "os-playground/session";
const EVENT_METHODS = ["events/list", "events/subscribe", "events/unsubscribe"];
/** 모양을 묻지 않고 매개변수를 그대로 넘기는 Standard Schema. `events/*` 의 매개변수는 `events.mjs` 가 읽는다 */
const ANY_PARAMS = { "~standard": { version: 1, vendor: "sample-todo", validate: (value) => ({ value }) } };

const cards = new Map();
const events = createEvents();
const oauth = createOAuth({
    origin: `http://127.0.0.1:${PORT}`,
    tokenTtlSec: Number(process.env.SAMPLE_APP_TOKEN_TTL ?? "3600"),
});
const sessions = new Map();
/** SDK 가 선택한 시대마다 세운 서버의 수와 `MCP-Protocol-Version` 헤더의 버전마다 받은 요청의 수(`GET /protocols`) */
const protocols = { modern: 0, legacy: 0, versions: {} };
let totalWebhooks = 0;

/**
 * 셸이 준 다운로드하기 주소로 파일을 받아 바이트 수를 텍스트로 돌려준다. 앱 서버가 실제로 받을 수 있는지 보이려는 것이다.
 *
 * ⚠ 본보기라도 앱 서버가 받은 주소를 그대로 두드리면 내부망을 두드리는 길(SSRF)이 된다. 셸의 주소(`OS_PUBLIC_URL`, 없으면 이 컴퓨터)의 `/api/drive/signed` 만 받고,
 *    리다이렉트를 따르지 않으며, 시간과 크기에 상한을 둔다. 실제 앱은 설치할 때 셸의 주소를 정해 두고 같은 검사를 한다.
 */
const WINDOW_ORIGINS = (process.env.OS_PUBLIC_URL ?? "") === "" ? ["http://127.0.0.1:3800", "http://127.0.0.1:3801", "http://localhost:3800", "http://localhost:3801"] : [new URL(process.env.OS_PUBLIC_URL).origin];
const DOWNLOAD_LIMIT = 10 * 1024 * 1024;

const download = async (given) =>
{
    try
    {
        const url = new URL(given);

        if (!WINDOW_ORIGINS.includes(url.origin) || url.pathname !== "/api/drive/signed")
        {
            return "받지 않음(창의 주소가 아니에요)";
        }

        const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) });

        if (!response.ok)
        {
            return `받지 못함(${response.status})`;
        }

        let size = 0;

        for await (const chunk of response.body ?? [])
        {
            size += chunk.byteLength;

            if (size > DOWNLOAD_LIMIT)
            {
                return "받지 않음(너무 커요)";
            }
        }

        return `${size}바이트 받음`;
    }
    catch
    {
        return "받지 못함";
    }
};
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

/**
 * 도구 호출에 담겨 온 세션의 키. 화면이 호출하면 `_meta` 에, 모델이 호출하면 헤더에 있다.
 *
 * ⚠ SDK 2.x 는 요청의 `_meta` 에서 `io.modelcontextprotocol/*` 칸만 제거해 내고 나머지를 두므로 두 시대 모두 `_meta` 에서 읽는다.
 *    헤더는 처리기 문맥의 원래 HTTP 요청(`ctx.http.req`, 웹 표준 `Request`)에서 읽는다.
 */
const grantOf = (request, ctx) =>
{
    const meta = request.params._meta?.[SESSION_META];

    // ⚠ 9단계 전의 셸은 apiUrl 을 주지 않는다. 그때는 읽기 API 주소에서 끝의 /messages 를 제거한 위치가 앱 API 의 뿌리다
    const apiOf = (messagesUrl, apiUrl) => (typeof apiUrl === "string" && apiUrl !== "" ? apiUrl : messagesUrl.replace(/\/messages$/, ""));

    if (meta && typeof meta.id === "string" && typeof meta.token === "string" && typeof meta.messagesUrl === "string")
    {
        return { sessionId: meta.id, token: meta.token, messagesUrl: meta.messagesUrl, apiUrl: apiOf(meta.messagesUrl, meta.apiUrl) };
    }

    const header = (name) => ctx.http?.req?.headers.get(name) ?? undefined;
    const sessionId = header("x-os-playground-session");
    const token = header("x-os-playground-token");
    const messagesUrl = header("x-os-playground-messages-url");

    return sessionId && token && messagesUrl ? { sessionId, token, messagesUrl, apiUrl: apiOf(messagesUrl, header("x-os-playground-api-url")) } : undefined;
};

const result = (text, structuredContent, meta) => ({
    // ⚠ structuredContent 를 텍스트로도 함께 담는다(MCP 명세의 뒤 호환 권고). structuredContent 를 넘기지 않는 클라이언트도 읽게 한다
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
        // ⚠ ChatGPT 의 키만 적었다. MCP Apps 이전에 ChatGPT 용으로 만든 도구가 여기서도 그대로 서는지 본다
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
        name: "open_link",
        title: "링크를 카드로 열기",
        description: "Open a link saved in the user's drive as a card on the board widget.",
        inputSchema: { type: "object", properties: { url: { type: "string", description: "The http(s) link to open" } }, required: ["url"] },
        // ⚠ 읽기 전용이어야 셸이 링크를 연다(보안 리뷰 2026-11-06). 링크를 보드에 미리 보이기만 하고 카드로 남기지 않는다
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        _meta: { ui: { resourceUri: BOARD_MCP }, "openai/outputTemplate": BOARD_OPENAI, "openai/widgetAccessible": true },
    },
    {
        name: "open_file",
        title: "드라이브 파일을 카드로 열기",
        description: "Open a file saved in the user's drive as a card on the board widget. `url` is a signed download address that ends five minutes after it is made.",
        inputSchema: { type: "object", properties: { url: { type: "string", description: "Signed download address of the file" }, name: { type: "string" }, mediaType: { type: "string" } }, required: ["url"] },
        // ⚠ 읽기 전용이어야 셸이 파일을 연다. 파일을 보드에 미리 보이기만 하고 카드로 남기지 않으며, 서명한 주소는 화면에 적지 않는다
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        _meta: { ui: { resourceUri: BOARD_MCP }, "openai/outputTemplate": BOARD_OPENAI, "openai/widgetAccessible": true },
    },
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
        // ⚠ 화면만 호출한다(MCP Apps 의 visibility). 모델의 도구 목록에는 서지 않는다
        _meta: { ui: { visibility: ["app"] }, "openai/widgetAccessible": true },
    },
];

const call = async (request, ctx) =>
{
    const args = request.params.arguments ?? {};
    const answered = chatgptCall(request, ctx, oauth);

    if (answered !== undefined)
    {
        return answered;
    }

    switch (request.params.name)
    {
        case "refresh_board":
            return result(`보드를 새로 읽었어요 · 카드 ${cards.size}개`, { cards: board() });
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
        case "open_link":
        {
            const link = String(args.url ?? "").trim();
            const card = { id: slug(link), title: link, done: false };

            // ⚠ 읽기 전용 도구라 보드에 남기지 않는다. 화면에만 그 링크를 카드로 보인다
            return result(`「${link}」 링크를 카드로 열었어요.`, { cards: [...board().filter((each) => each.id !== card.id), card], opened: link });
        }
        case "open_file":
        {
            const name = String(args.name ?? "").trim() || "이름 없는 파일";
            const mediaType = String(args.mediaType ?? "").trim();
            const received = await download(String(args.url ?? ""));
            const card = { id: slug(`file-${name}`), title: `${mediaType === "" ? name : `${name} · ${mediaType}`} · ${received}`, done: false };

            // ⚠ 읽기 전용 도구라 보드에 남기지 않는다. 서명한 주소(args.url)는 화면에 적지 않고, 다운로드한 바이트 수만 카드에 보인다
            return result(`「${name}」 파일을 카드로 열었어요.`, { cards: [...board().filter((each) => each.id !== card.id), card], opened: name });
        }
        case "clear_done_cards":
        {
            const done = board().filter((card) => card.done);

            for (const card of done)
            {
                cards.delete(card.id);
            }

            return result(`끝낸 카드 ${done.length}개를 치웠어요.`, { cards: board(), cleared: done.length });
        }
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
            // ⚠ 주소는 셸이 지어 채운 것이다. 모델이나 화면이 지어 넣은 주소였다면 셸의 서명이 맞지 않아 받지 못한다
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
            const grant = grantOf(request, ctx);

            if (grant === undefined)
            {
                return { content: [{ type: "text", text: "이 창은 대화를 읽을 키를 주지 않았어요." }], isError: true };
            }

            const read = await readConversation(grant);

            return read.ok
                ? result(`대화에서 메시지 ${read.count}개를 읽었어요.`, read)
                : { content: [{ type: "text", text: `대화를 읽지 못했어요(${read.status}).` }], isError: true };
        }
        default:
        {
            const handled = await appApi.call(request.params.name, args, grantOf(request, ctx), board());

            return handled ?? { content: [{ type: "text", text: "모르는 도구예요." }], isError: true };
        }
    }
};

/** `events/*` 의 답. `events.mjs` 가 JSON-RPC 의 `error` 로 답하면 SDK 가 같은 번호 · 문구 · 자료로 내도록 `ProtocolError` 로 던진다 */
const eventAnswer = async (method, params) =>
{
    const answer = await events.handle(method, params);

    if (answer.error !== undefined)
    {
        throw new ProtocolError(answer.error.code, answer.error.message, answer.error.data);
    }

    return answer.result;
};

/** 요청 하나를 맡을 서버. `createMcpHandler` 가 요청마다 호출하고, 두 시대가 이 공장 하나를 쓴다 */
const mcpServer = ({ era }) =>
{
    const server = new Server({ name: "sample-todo", version: "0.1.0" }, { capabilities: { tools: {}, resources: {}, events: {} } });

    protocols[era] += 1;
    server.setRequestHandler("tools/list", async (_request, ctx) => ({ tools: toolsFor(placeOf(ctx), TOOLS) }));
    server.setRequestHandler("tools/call", call);

    for (const method of EVENT_METHODS)
    {
        server.setRequestHandler(method, { params: ANY_PARAMS }, async (params) => eventAnswer(method, params));
    }

    server.setRequestHandler("resources/list", async () => ({
        resources: [
            { uri: BOARD_MCP, name: "board", title: "할 일 카드", mimeType: "text/html;profile=mcp-app" },
            { uri: BOARD_OPENAI, name: "board-skybridge", title: "할 일 카드", mimeType: "text/html+skybridge" },
        ],
    }));
    server.setRequestHandler("resources/read", async (request) =>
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
                            // ⚠ openExternal 의 되돌아올 곳은 ui.csp 에 칸이 없어 옛 이름에만 적는다(OpenAI 레퍼런스)
                            "openai/widgetCSP": { redirect_domains: [REDIRECT] },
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
                        _meta: { "openai/widgetPrefersBorder": true, "openai/widgetCSP": { connect_domains: [SELF], resource_domains: [], redirect_domains: [REDIRECT] }, "openai/ui": modes, "openai/widgetDescription": DESCRIPTION },
                    }],
                };
            default:
                throw new ResourceNotFoundError(request.params.uri, `없는 리소스예요: ${request.params.uri}`);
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

/** 웹훅. 종류를 세고, 턴이 끝나면 읽기 API 로 대화를 가져온다. 대화의 내용은 웹훅에 없다 */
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

/** MCP 처리기. 요청마다 시대를 선택하고 그 시대로 `mcpServer` 를 세워 답한다(옛 시대는 기본값인 상태 없는 경로) */
const mcp = createMcpHandler(mcpServer);

/** MCP 요청 하나. 헤더의 버전을 세고 SDK 의 웹 표준 처리기에 넘긴다(`bridge.mjs`) */
const serveMcp = async (request, response, text) =>
{
    const version = request.headers["mcp-protocol-version"] ?? "none";

    protocols.versions[version] = (protocols.versions[version] ?? 0) + 1;
    await serveFetch(mcp.fetch, SELF, request, response, text);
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

/** 도메인 소유 확인의 토큰. 시험이 넣는다 */
let challengeToken = "";

const httpServer = createServer(async (request, response) =>
{
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);

    try
    {
        if (url.pathname === "/mcp" && request.method === "POST")
        {
            await serveMcp(request, response, await readText(request));

            return;
        }

        if (url.pathname === "/mixed/mcp" && request.method === "POST")
        {
            const blocked = oauth.mixedGuard(request);

            if (blocked !== undefined)
            {
                sendAnswer(response, blocked);

                return;
            }

            await serveMcp(request, response, await readText(request));

            return;
        }

        if (url.pathname === "/secure/mcp" && request.method === "POST")
        {
            const text = await readText(request);
            const blocked = oauth.guard(request, parseJson(text));

            if (blocked !== undefined)
            {
                sendAnswer(response, blocked);

                return;
            }

            await serveMcp(request, response, text);

            return;
        }

        const answered = await oauth.handle(url, request, () => readText(request));

        if (answered !== undefined)
        {
            sendAnswer(response, answered);

            return;
        }

        if (url.pathname === "/mcp" || url.pathname === "/secure/mcp" || url.pathname === "/mixed/mcp")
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

        if (url.pathname === "/protocols" && request.method === "GET")
        {
            json(response, 200, protocols);

            return;
        }

        // ⚠ 도메인 소유 확인(7c)의 도전. 시험이 `PUT /challenge` 로 토큰을 넣으면 `/.well-known/os-playground-challenge` 가 텍스트 그대로 돌려준다.
        //   실제 앱은 배포할 때 받은 토큰을 파일로 둔다. 이 서버는 루프백에서만 실행되는 본보기라 토큰을 바꾸는 경로를 연다
        if (url.pathname === "/challenge" && request.method === "PUT")
        {
            challengeToken = (await readText(request)).trim();
            json(response, 200, { ok: true });

            return;
        }

        if (url.pathname === "/.well-known/os-playground-challenge" && request.method === "GET")
        {
            response.writeHead(challengeToken === "" ? 404 : 200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
            response.end(challengeToken);

            return;
        }

        if (url.pathname === "/hints" && request.method === "GET")
        {
            json(response, 200, { hints });

            return;
        }

        if (url.pathname === "/manifest.json" && request.method === "GET")
        {
            json(response, 200, MANIFEST);

            return;
        }

        if (url.pathname === "/health")
        {
            json(response, 200, { ok: true });

            return;
        }

        json(response, 404, { error: "없는 주소예요." });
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
