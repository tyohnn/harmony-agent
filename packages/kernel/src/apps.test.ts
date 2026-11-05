import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { encodeLine, type RecordingEntry, type SessionEvent, type TurnOptions } from "@os-playground/session";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { appResource, callAppTool, installApp, listApps, uninstallApp } from "./apps";
import { localConfig, type KernelConfig } from "./config";
import { appMessages, grantToken, SESSION_META } from "./grants";
import { flushSession, forgetSessions, setSessionFlags, startSession, subscribe } from "./sessions";
import { widgetAction } from "./widgets";

/**
 * 앱을 설치하고, 녹취를 재생한 세션에서 웹훅 · 읽기 API · 화면의 도구 호출 · 화면의 동작을 끝까지 잰다.
 * 앱 서버는 이 테스트가 띄우는 작은 MCP 서버이고, 같은 서버가 웹훅도 받는다.
 */
let root = "";
let config: KernelConfig;
let server: HttpServer;
let base = "";
const saved = { workspaces: process.env.KERNEL_WORKSPACES, apps: process.env.KERNEL_APPS };
const hooks: Array<{ readonly body: Record<string, unknown>; readonly token: string }> = [];
const toolCalls: Array<{ readonly name: string; readonly meta: unknown }> = [];

const PROMPT = "카드 만들어 줘";
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const entry = (event: SessionEvent): RecordingEntry => ({ kind: "event", at: 0, event });

const mcp = (): Server =>
{
    const app = new Server({ name: "test-app", version: "0" }, { capabilities: { tools: {}, resources: {} } });

    app.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
            { name: "add_card", inputSchema: { type: "object" }, _meta: { ui: { resourceUri: "ui://test-app/board.html" } } },
            { name: "secret", inputSchema: { type: "object" }, _meta: { ui: { visibility: ["model"] } } },
        ],
    }));
    app.setRequestHandler(CallToolRequestSchema, async (request) =>
    {
        toolCalls.push({ name: request.params.name, meta: request.params._meta });

        return { content: [{ type: "text", text: "끝냈어요" }], structuredContent: { ok: true } };
    });
    app.setRequestHandler(ReadResourceRequestSchema, async (request) => ({ contents: [{ uri: request.params.uri, mimeType: "text/html;profile=mcp-app", text: "<html>보드</html>", _meta: { ui: { prefersBorder: true } } }] }));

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

const manifest = (permissions: ReadonlyArray<string>) => ({
    id: "test-app",
    name: "시험 앱",
    server: { url: `${base}/mcp` },
    webhook: { url: `${base}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions,
});

const until = async (check: () => boolean): Promise<void> =>
{
    for (let tries = 0; tries < 200 && !check(); tries += 1)
    {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
};

const finishedSession = async (options?: TurnOptions): Promise<string> =>
{
    const { id } = await startSession({ text: PROMPT, ...(options === undefined ? {} : { options }) }, config);
    const events: Array<SessionEvent> = [];

    await subscribe(id, 0, (timed) => events.push(timed.event), config);
    await until(() => events.some((event) => event.kind === "session.finished"));
    await flushSession(id);

    return id;
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-apps-"));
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
            entry({ kind: "hook", name: "UserPromptSubmit", input: { prompt: PROMPT } }),
            entry({ kind: "tool.called", toolUseId: "t1", name: "mcp__test-app__add_card", input: { title: "우유 사기" } }),
            entry({ kind: "tool.returned", toolUseId: "t1", output: "만들었어요", isError: false }),
            entry({ kind: "app.widget", appId: "test-app", toolUseId: "t1", tool: "add_card", resourceUri: "ui://test-app/board.html", flavor: "mcp-app", input: { title: "우유 사기" }, result: { content: [] } }),
            entry({ kind: "assistant.text", messageId: "m1", index: 0, text: "만들었어요." }),
            entry({ kind: "session.finished", subtype: "success", isError: false, costUsd: 0.01, durationMs: 10, turns: 1, usage }),
        ].map((line) => encodeLine(line, places)),
    ];

    writeFileSync(join(root, "recordings", "20261105-000000.jsonl"), `${lines.join("\n")}\n`);
    config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);

    server = createServer((request, response) =>
    {
        void (async () =>
        {
            if (request.url === "/webhooks")
            {
                const body = await bodyOf(request);

                hooks.push({ body: typeof body === "object" && body !== null ? Object.fromEntries(Object.entries(body)) : {}, token: String(request.headers["x-os-playground-token"] ?? "") });
                response.writeHead(202).end();

                return;
            }

            const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
            const app = mcp();

            await app.connect(transport);
            await transport.handleRequest(request, response, await bodyOf(request));
        })();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () =>
{
    forgetSessions();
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

describe("앱", () =>
{
    it("설치한 앱은 파일에 남고, 같은 번호로 다시 설치하면 바뀌며, 지우면 빠진다", async () =>
    {
        expect((await installApp(manifest([]), config)).ok).toBe(true);
        expect((await installApp(manifest(["conversation.read"]), config)).ok).toBe(true);
        expect((await listApps(config)).map((app) => app.permissions)).toEqual([["conversation.read"]]);
        expect(await uninstallApp("test-app", config)).toBe(true);
        expect(await listApps(config)).toEqual([]);
    });

    it("잘못된 매니페스트는 설치하지 않고 까닭을 돌려준다", async () =>
    {
        expect(await installApp({ ...manifest([]), id: "Test_App" }, config)).toEqual({ ok: false, reason: "앱 번호는 영문 소문자로 시작하고 소문자 · 숫자 · 하이픈만 써요." });
        expect(await listApps(config)).toEqual([]);
    });

    it("녹취를 재생한 세션도 장부에 덧붙은 사건이 구독한 앱에 웹훅으로 간다. 훅은 가지 않고 본문에는 종류와 번호만 있다", async () =>
    {
        await installApp(manifest([]), config);
        hooks.length = 0;

        const id = await finishedSession();

        await until(() => hooks.filter((hook) => hook.body.session_id === id).length >= 3);

        const mine = hooks.filter((hook) => hook.body.session_id === id);

        expect(mine.map((hook) => hook.body.type)).toEqual(["session.started", "app.tool_called", "session.turn_finished"]);
        expect(mine[1]?.body).toMatchObject({ app_id: "test-app", tool_use_id: "t1" });
        expect(JSON.stringify(mine)).not.toContain("우유 사기");
        expect(JSON.stringify(mine)).not.toContain("UserPromptSubmit");
        expect((await appMessages("test-app", id, mine[2]?.token ?? "", config)).ok).toBe(true);
    });

    it("그 앱 · 그 세션의 열쇠로 읽기 API 를 부르면 권한만큼의 대화가 오고, 다른 세션이나 다른 앱이나 끝난 열쇠는 거절한다", async () =>
    {
        await installApp(manifest([]), config);

        const id = await finishedSession();
        const token = grantToken("test-app", id, config.tenantId, new Date());
        const narrow = await appMessages("test-app", id, token, config);

        expect(narrow.ok && narrow.conversation).toEqual({ scope: "own_calls", messages: [{ role: "tool", tool_use_id: "t1", tool: "add_card", input: { title: "우유 사기" }, output: "만들었어요", is_error: false, at: expect.any(Number) }] });

        await installApp(manifest(["conversation.read"]), config);

        const wide = await appMessages("test-app", id, token, config);

        expect(wide.ok && wide.conversation.messages.map((message) => message.role)).toEqual(["user", "tool", "assistant"]);
        expect(await appMessages("test-app", "other-session", token, config)).toEqual({ ok: false, status: 401 });
        expect(await appMessages("test-app", id, grantToken("other-app", id, config.tenantId, new Date()), config)).toEqual({ ok: false, status: 401 });
        expect(await appMessages("test-app", id, grantToken("test-app", id, config.tenantId, new Date(Date.now() - 2 * 60 * 60 * 1000)), config)).toEqual({ ok: false, status: 401 });
    });

    it("세션을 보관하면 구독한 앱에 session.ended 가 간다", async () =>
    {
        await installApp(manifest([]), config);

        const id = await finishedSession();

        await setSessionFlags(id, { archived: true }, config);
        await until(() => hooks.some((hook) => hook.body.type === "session.ended"));

        expect(hooks.filter((hook) => hook.body.type === "session.ended").map((hook) => hook.body)).toEqual([expect.objectContaining({ type: "session.ended", session_id: id })]);
    });

    it("화면 틀은 앱 서버에서 읽고, 화면이 부른 도구는 _meta 의 열쇠와 함께 그 앱 서버로 간다. visibility 에 app 이 없는 도구는 거절한다", async () =>
    {
        await installApp(manifest([]), config);
        toolCalls.length = 0;

        const resource = await appResource("test-app", "ui://test-app/board.html", config);

        expect(resource).toEqual({ ok: true, value: { html: "<html>보드</html>", mimeType: "text/html;profile=mcp-app", meta: { ui: { prefersBorder: true } } } });
        expect(await appResource("missing", "ui://x", config)).toEqual({ ok: false, reason: "missing-app" });

        const called = await callAppTool("test-app", "add_card", { title: "빵" }, { [SESSION_META]: { id: "s1" } }, config);

        expect(called.ok && called.value).toMatchObject({ structuredContent: { ok: true } });
        // ⚠ SDK 가 진행 알림을 받으려고 progressToken 을 함께 싣는다(화면이 부른 도구의 진행 · 7b)
        expect(toolCalls).toEqual([{ name: "add_card", meta: { [SESSION_META]: { id: "s1" }, progressToken: expect.any(Number) } }]);
        expect(await callAppTool("test-app", "secret", {}, {}, config)).toEqual({ ok: false, reason: "forbidden" });
        expect(await callAppTool("test-app", "nothing", {}, {}, config)).toEqual({ ok: false, reason: "not-found" });
    });

    it("화면이 보낸 말은 그 세션에서 사람이 마지막으로 고른 모델 · 노력 · 권한 방식으로 나간다", async () =>
    {
        await installApp(manifest([]), config);

        const id = await finishedSession({ model: "haiku-5.5", effort: "low" });

        expect(await widgetAction(id, "t1", { kind: "message", text: "정리해 줘" }, config)).toBe("sent");

        const events: Array<SessionEvent> = [];

        await subscribe(id, 0, (timed) => events.push(timed.event), config);
        expect(events.filter((event) => event.kind === "user.said").map((event) => event.kind === "user.said" ? event.options : undefined)).toEqual([{ model: "haiku-5.5", effort: "low" }, { model: "haiku-5.5", effort: "low" }]);
    });

    it("화면의 말 보내기와 문맥 붙이기는 권한 없이 된다(Claude · ChatGPT 처럼). 화면 상태와 문맥은 세션의 사건으로 남는다", async () =>
    {
        await installApp(manifest([]), config);

        const id = await finishedSession();

        expect(await widgetAction(id, "t1", { kind: "context", text: "골랐어요" }, config)).toBe("saved");
        expect(await widgetAction(id, "t1", { kind: "state", state: { done: ["c1"] } }, config)).toBe("saved");
        expect(await widgetAction(id, "nope", { kind: "state", state: {} }, config)).toBe("missing");
        expect(await widgetAction(id, "t1", { kind: "message", text: "다음은?" }, config)).toBe("sent");

        const events: Array<SessionEvent> = [];

        await subscribe(id, 0, (timed) => events.push(timed.event), config);
        expect(events.filter((event) => event.kind === "app.state" || event.kind === "app.context" || (event.kind === "user.said" && event.text === "다음은?")).map((event) => event.kind)).toEqual(["app.context", "app.state", "user.said"]);
    });
});
