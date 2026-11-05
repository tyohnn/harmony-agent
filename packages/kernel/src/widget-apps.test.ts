import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListResourcesRequestSchema, ListResourceTemplatesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { encodeLine, type RecordingEntry, type SessionEvent } from "@os-playground/session";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fileDownloadUrl, openDownload, saveWidgetFile, sessionFileList } from "./app-files";
import { appResource, appTools, getApp, installApp } from "./apps";
import { localConfig, type KernelConfig } from "./config";
import { SESSION_META } from "./grants";
import { flushSession, forgetSessions, sessionFilePath, startSession, subscribe } from "./sessions";
import { callWidgetTool, widgetList } from "./widget-calls";

/**
 * 7b 의 화면 일: 여러 쪽의 도구 목록, 리소스 목록의 `_meta`, 화면이 부른 도구의 진행 · 멈춤 · 힌트 · 파일 칸, 화면이 올린 파일과
 * 서명한 내려받기 주소. 앱 서버는 이 테스트가 띄우는 작은 MCP 서버이고 진행 알림을 흘리려고 SSE 로 답한다.
 */
let root = "";
let config: KernelConfig;
let server: HttpServer;
let base = "";
let sessionId = "";
const saved = { workspaces: process.env.KERNEL_WORKSPACES, apps: process.env.KERNEL_APPS };
const calls: Array<{ readonly name: string; readonly args: unknown; readonly meta: unknown }> = [];

const PROMPT = "보드 보여 줘";
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const entry = (event: SessionEvent): RecordingEntry => ({ kind: "event", at: 0, event });
const FILE_SCHEMA = { type: "object", properties: { download_url: { type: "string" }, file_id: { type: "string" }, mime_type: { type: "string" }, file_name: { type: "string" } }, required: ["download_url", "file_id"] };

const mcp = (): Server =>
{
    const app = new Server({ name: "widget-app", version: "0" }, { capabilities: { tools: {}, resources: {} } });

    // ⚠ 도구 목록은 두 쪽이다. 둘째 쪽의 도구도 화면이 부를 수 있어야 한다
    app.setRequestHandler(ListToolsRequestSchema, async (request) => (request.params?.cursor === "2"
        ? { tools: [{ name: "read_file", inputSchema: { type: "object", properties: { file: FILE_SCHEMA } }, _meta: { "openai/fileParams": ["file"] } }, { name: "model_only", inputSchema: { type: "object" }, _meta: { ui: { visibility: ["model"] } } }] }
        : { tools: [{ name: "show_board", inputSchema: { type: "object" }, _meta: { ui: { resourceUri: "ui://widget-app/board.html" } } }, { name: "slow", inputSchema: { type: "object" } }], nextCursor: "2" }));
    app.setRequestHandler(CallToolRequestSchema, async (request, extra) =>
    {
        calls.push({ name: request.params.name, args: request.params.arguments, meta: request.params._meta });

        if (request.params.name === "slow")
        {
            const token = request.params._meta?.progressToken;

            if (token !== undefined)
            {
                await extra.sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: 1, total: 2, message: "반쯤 했어요" } });
            }

            await new Promise((resolve) => setTimeout(resolve, request.params.arguments?.wait === true ? 1500 : 10).unref());
        }

        return { content: [{ type: "text", text: "끝냈어요" }], structuredContent: { name: request.params.name } };
    });
    app.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: [{ uri: "ui://widget-app/board.html", name: "board", mimeType: "text/html;profile=mcp-app", _meta: { ui: { prefersBorder: false, domain: "https://board.example.com" } } }] }));
    app.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({ resourceTemplates: [{ uriTemplate: "ui://widget-app/{name}.html", name: "pages" }] }));
    app.setRequestHandler(ReadResourceRequestSchema, async (request) => ({ contents: [{ uri: request.params.uri, mimeType: "text/html;profile=mcp-app", text: "<html>보드</html>", _meta: { "openai/widgetDescription": "보드예요" } }] }));

    return app;
};

const bodyOf = async (request: IncomingMessage): Promise<unknown> =>
{
    const chunks: Array<Buffer> = [];

    for await (const chunk of request)
    {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }

    return chunks.length === 0 ? undefined : JSON.parse(Buffer.concat(chunks).toString("utf8"));
};

const until = async (check: () => boolean): Promise<void> =>
{
    for (let tries = 0; tries < 200 && !check(); tries += 1)
    {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
};

const eventsOf = async (id: string): Promise<ReadonlyArray<SessionEvent>> =>
{
    const events: Array<SessionEvent> = [];

    await subscribe(id, 0, (timed) => events.push(timed.event), config);

    return events;
};

const queryOf = (url: string) =>
{
    const parsed = new URL(url);

    return { fileId: decodeURIComponent(parsed.pathname.split("/").at(-1) ?? ""), session: parsed.searchParams.get("session") ?? "", expires: parsed.searchParams.get("expires") ?? "", signature: parsed.searchParams.get("signature") ?? "" };
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-widget-apps-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_APPS = join(root, "apps.json");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));

    const places = { cwd: "/recorded/cwd", root: "/recorded/root" };
    const lines = [
        encodeLine({ kind: "header", version: 1, prompt: PROMPT, model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0.0.0" }, places),
        ...[
            entry({ kind: "user.said", text: PROMPT }),
            entry({ kind: "session.started", sessionId: "sdk-1", model: "m", cwd: "/recorded/cwd", tools: [], permissionMode: "auto" }),
            entry({ kind: "tool.called", toolUseId: "t1", name: "mcp__widget-app__show_board", input: {} }),
            entry({ kind: "tool.returned", toolUseId: "t1", output: "보드", isError: false }),
            entry({ kind: "app.widget", appId: "widget-app", toolUseId: "t1", tool: "show_board", resourceUri: "ui://widget-app/board.html", flavor: "mcp-app", input: {}, result: { content: [] } }),
            entry({ kind: "session.finished", subtype: "success", isError: false, costUsd: 0.01, durationMs: 10, turns: 1, usage }),
        ].map((line) => encodeLine(line, places)),
    ];

    writeFileSync(join(root, "recordings", "20261105-000000.jsonl"), `${lines.join("\n")}\n`);
    config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);

    server = createServer((request, response) =>
    {
        void (async () =>
        {
            const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
            const app = mcp();

            response.on("close", () =>
            {
                void transport.close();
                void app.close();
            });
            await app.connect(transport);
            await transport.handleRequest(request, response, await bodyOf(request));
        })();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await installApp({ id: "widget-app", name: "화면 앱", server: { url: `${base}/mcp` }, permissions: [] }, config);

    const { id } = await startSession({ text: PROMPT }, config);
    const events = await eventsOf(id);

    await until(() => events.some((event) => event.kind === "session.finished"));
    await flushSession(id);
    sessionId = id;
});

afterAll(async () =>
{
    forgetSessions();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(root, { recursive: true, force: true });

    for (const [key, value] of [["KERNEL_WORKSPACES", saved.workspaces], ["KERNEL_APPS", saved.apps]] as const)
    {
        if (value === undefined)
        {
            delete process.env[key];
        }
        else
        {
            process.env[key] = value;
        }
    }
});

describe("화면이 앱 서버에 묻는 일", () =>
{
    it("도구 목록이 여러 쪽이면 nextCursor 를 따라 모두 읽는다", async () =>
    {
        const app = await getApp("widget-app", config);

        expect(app === undefined ? [] : (await appTools(app, config)).map((tool) => tool.name)).toEqual(["show_board", "slow", "read_file", "model_only"]);
    });

    it("화면 틀의 _meta.ui 가 읽은 답에 없으면 리소스 목록(resources/list)의 것을 쓰고, 나머지 열쇠는 읽은 답의 것을 쓴다", async () =>
    {
        const read = await appResource("widget-app", "ui://widget-app/board.html", config);

        expect(read.ok ? read.value.meta : undefined).toEqual({ ui: { prefersBorder: false, domain: "https://board.example.com" }, "openai/widgetDescription": "보드예요" });
    });

    it("화면의 tools/list 에는 화면이 부를 수 있는 도구만 서고, resources/list · resources/templates/list 는 서버의 목록 그대로다", async () =>
    {
        const tools = await widgetList("widget-app", "tools", config);
        const templates = await widgetList("widget-app", "templates", config);

        expect(tools.ok ? JSON.stringify(tools.value) : "").not.toContain("model_only");
        expect(tools.ok ? JSON.stringify(tools.value) : "").toContain("read_file");
        expect(templates.ok ? templates.value : undefined).toMatchObject({ resourceTemplates: [{ uriTemplate: "ui://widget-app/{name}.html" }] });
    });

    it("화면이 부른 도구에는 세션의 열쇠와 openai/locale · openai/userAgent 힌트가 _meta 로 실린다", async () =>
    {
        calls.length = 0;

        const result = await callWidgetTool("widget-app", "show_board", {}, { sessionId, locale: "ko-KR", userAgent: "os-playground/0.1" }, config);

        expect(result.ok).toBe(true);
        expect(calls[0]?.meta).toMatchObject({ "openai/locale": "ko-KR", "openai/userAgent": "os-playground/0.1", [SESSION_META]: { id: sessionId } });
    });

    it("화면이 부른 도구가 진행을 알리면 그 진행을 넘겨받는다", async () =>
    {
        const seen: Array<unknown> = [];
        const result = await callWidgetTool("widget-app", "slow", {}, { sessionId, onProgress: (progress) => seen.push(progress) }, config);

        expect(result.ok).toBe(true);
        expect(seen).toEqual([{ progress: 1, total: 2, message: "반쯤 했어요" }]);
    });

    it("화면이나 사람이 멈추면 도구 호출을 끊고 멈춤으로 끝난다", async () =>
    {
        const abort = new AbortController();
        const pending = callWidgetTool("widget-app", "slow", { wait: true }, { sessionId, signal: abort.signal }, config);

        setTimeout(() => abort.abort(), 200);

        expect(await pending).toEqual({ ok: false, reason: "cancelled" });
    });
});

describe("화면이 올린 파일", () =>
{
    it("화면이 올린 파일은 그 세션의 .attachments/ 에 남고 app.file 사건과 서버가 지은 번호가 남는다. 그 세션에 없는 화면은 올리지 못한다", async () =>
    {
        const saved = await saveWidgetFile(sessionId, "t1", { name: "memo.txt", mediaType: "text/plain", data: Buffer.from("우유 사기").toString("base64") }, config);

        expect(saved.ok).toBe(true);

        const file = saved.ok ? saved.file : undefined;
        const events = await eventsOf(sessionId);

        expect(file?.fileId).toMatch(/^file_[0-9a-f]{24}$/);
        expect(events.filter((event) => event.kind === "app.file")).toMatchObject([{ appId: "widget-app", toolUseId: "t1", fileId: file?.fileId, name: "memo.txt", mediaType: "text/plain" }]);
        expect(file?.path).toMatch(/^\.attachments\/.*memo\.txt$/);
        expect(existsSync((await sessionFilePath(sessionId, file?.path ?? "missing", config)) ?? "")).toBe(true);
        expect((await sessionFileList(sessionId, config))?.map((listed) => listed.fileId)).toContain(file?.fileId);
        expect(await saveWidgetFile(sessionId, "t9", { name: "x.txt", mediaType: "text/plain", data: "" }, config)).toEqual({ ok: false, reason: "missing" });
    });

    it("내려받기 주소는 그 세션의 파일에만 지어지고 5분 동안 듣는다. 서명이 틀리거나 때가 지나면 받지 못한다", async () =>
    {
        const saved = await saveWidgetFile(sessionId, "t1", { name: "list.txt", mediaType: "text/plain", data: Buffer.from("빵").toString("base64") }, config);
        const fileId = saved.ok ? saved.file.fileId : "";
        const now = Date.now();
        const url = await fileDownloadUrl(sessionId, fileId, config, now);
        const query = queryOf(url ?? "");
        const opened = await openDownload(fileId, query, config, now + 1000);

        expect(url).toContain(`/api/files/${fileId}?`);
        expect(opened.ok ? readFileSync(opened.path, "utf8") : "").toBe("빵");
        expect(await openDownload(fileId, query, config, now + 5 * 60 * 1000 + 1)).toEqual({ ok: false, reason: "expired" });
        expect(await openDownload(fileId, { ...query, signature: `${query.signature.slice(0, -1)}${query.signature.endsWith("A") ? "B" : "A"}` }, config, now)).toEqual({ ok: false, reason: "forbidden" });
        expect(await openDownload("file_000000000000000000000000", query, config, now)).toEqual({ ok: false, reason: "forbidden" });
        expect(await fileDownloadUrl(sessionId, "file_000000000000000000000000", config, now)).toBeUndefined();
    });

    it("파일 칸(openai/fileParams)이 있는 도구는 세션의 파일로 download_url 을 다시 채우고, 화면이 지어 넣은 주소는 버리며, 모르는 파일이면 부르지 않는다", async () =>
    {
        const saved = await saveWidgetFile(sessionId, "t1", { name: "photo.txt", mediaType: "text/plain", data: Buffer.from("사진").toString("base64") }, config);
        const fileId = saved.ok ? saved.file.fileId : "";

        calls.length = 0;
        expect((await callWidgetTool("widget-app", "read_file", { file: { file_id: fileId, download_url: "https://evil.example/x" } }, { sessionId }, config)).ok).toBe(true);

        const sent = calls[0]?.args;
        const file = typeof sent === "object" && sent !== null && "file" in sent ? sent.file : undefined;
        const url = typeof file === "object" && file !== null && "download_url" in file && typeof file.download_url === "string" ? file.download_url : "";

        expect(file).toMatchObject({ file_id: fileId, mime_type: "text/plain", file_name: "photo.txt" });
        expect(url).not.toContain("evil");
        expect((await openDownload(fileId, queryOf(url), config)).ok).toBe(true);
        expect(await callWidgetTool("widget-app", "read_file", { file: { file_id: "file_unknown" } }, { sessionId }, config)).toEqual({ ok: false, reason: "invalid" });
    });
});
