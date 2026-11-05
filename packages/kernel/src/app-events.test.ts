import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { blankConfig, memoryStore } from "@os-playground/agents";
import { encodeLine, type RecordingEntry, type SessionEvent } from "@os-playground/session";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { receiveAppEvent, type AppEventResult } from "./app-event-inbox";
import { appEventChoices, removeApp, subscribeAppEvents, unsubscribeAppEvents } from "./app-events";
import { installApp } from "./apps";
import { localConfig, type KernelConfig } from "./config";
import { signHook } from "./hooks";
import { createAgent, hire } from "./instances";
import { flushSession, forgetSessions, subscribe } from "./sessions";
import { deploymentRuns, setDeploymentStatus } from "./wake";

/**
 * 앱 이벤트(8b). 설치한 앱의 MCP Events 를 구독하고, 앱이 서명해 보낸 사건이 배포를 깨운다.
 *
 * 앱 서버는 이 테스트가 띄우는 작은 HTTP 서버다. `initialize` · 도구는 SDK 서버가 답하고, SDK 에 없는 `events/*` 는 JSON-RPC 를 그대로
 * 읽어 답한다. 같은 서버가 창의 콜백(`/api/apps/<앱>/events/<구독>`)도 맡아 받은 바이트를 `receiveAppEvent` 에 넘긴다.
 * 차례는 녹취 재생으로 돌려 실물 모델을 부르지 않는다.
 *
 * ⚠ 앱이 보내는 서명의 시각은 벽시계다. 시계를 넣어 재는 것(오래된 시각 · 같은 번호)은 `receiveAppEvent` 를 바로 불러 잰다.
 */
let root = "";
let base = "";
let server: HttpServer;
let config: KernelConfig;
let baseConfig: KernelConfig;
const saved = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES, apps: process.env.KERNEL_APPS, publicUrl: process.env.OS_PUBLIC_URL };

const TODAY = "오늘 할 일을 정리해 줘";
const NINE = new Date("2026-11-05T00:00:12.000Z");
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const entry = (event: SessionEvent): RecordingEntry => ({ kind: "event", at: 0, event });

interface Remote
{
    readonly id: string;
    readonly name: string;
    readonly url: string;
    readonly secret: string;
}

/** 앱 서버가 들고 있는 구독. 열쇠는 「이름 콜백」이다(MCP Events 는 이름 · 인자 · 콜백으로 구독을 가린다) */
const remote = new Map<string, Remote>();
const verified: Array<{ readonly url: string; readonly ok: boolean }> = [];
const unsubscribed: Array<string> = [];
const app = { failNext: undefined as number | undefined };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const textOf = async (request: IncomingMessage): Promise<string> =>
{
    const chunks: Array<Buffer> = [];

    for await (const chunk of request)
    {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }

    return Buffer.concat(chunks).toString("utf8");
};

const signed = (secret: string, id: string, body: string, subscriptionId: string, at: Date = new Date()): Record<string, string> =>
{
    const timestamp = String(Math.floor(at.getTime() / 1000));

    return { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": signHook(secret, id, timestamp, body), "x-mcp-subscription-id": subscriptionId };
};

/** 앱 서버가 콜백을 확인한다. 한 번만 쓰는 challenge 를 서명해 보내고, 같은 값이 돌아와야 구독을 받는다 */
const verify = async (url: string, secret: string, subscriptionId: string): Promise<boolean> =>
{
    const challenge = randomUUID();
    const body = JSON.stringify({ type: "verification", challenge });
    const response = await fetch(url, { method: "POST", headers: signed(secret, `msg_verification_${randomUUID()}`, body, subscriptionId), body });
    const reply: unknown = response.ok ? await response.json() : undefined;
    const ok = isRecord(reply) && reply.challenge === challenge;

    verified.push({ url, ok });

    return ok;
};

const EVENTS = [
    { name: "card.added", description: "카드가 생겼어요.", delivery: ["webhook"], inputSchema: { type: "object" }, payloadSchema: { type: "object" } },
    { name: "card.completed", delivery: ["webhook"] },
    { name: "card.polled", delivery: ["poll"] },
];

/** SDK 에 없는 `events/*` 를 JSON-RPC 로 답한다 */
const events = async (method: string, params: Readonly<Record<string, unknown>>): Promise<{ readonly result: unknown } | { readonly error: { readonly code: number; readonly message: string } }> =>
{
    const name = typeof params.name === "string" ? params.name : "";
    const delivery = isRecord(params.delivery) ? params.delivery : {};
    const url = typeof delivery.url === "string" ? delivery.url : "";

    switch (method)
    {
        case "events/list":
            return { result: { events: EVENTS } };
        case "events/subscribe":
        {
            const secret = typeof delivery.secret === "string" ? delivery.secret : "";
            const id = `sub_${name}_${url.split("/").at(-1) ?? ""}`;

            if (app.failNext !== undefined)
            {
                const code = app.failNext;

                app.failNext = undefined;

                return { error: { code, message: "콜백을 확인하지 못했어요." } };
            }

            if (delivery.mode !== "webhook" || !secret.startsWith("whsec_") || !(await verify(url, secret, id)))
            {
                return { error: { code: -32015, message: "콜백을 확인하지 못했어요." } };
            }

            remote.set(`${name} ${url}`, { id, name, url, secret });

            return { result: { id, refreshBefore: null, cursor: null, truncated: false } };
        }
        case "events/unsubscribe":
            remote.delete(`${name} ${url}`);
            unsubscribed.push(`${name} ${url}`);

            return { result: {} };
        default:
            return { error: { code: -32601, message: "Method not found" } };
    }
};

/** 앱이 사건을 낸다. 그 이름을 구독한 콜백마다 서명해 보내고 답의 상태를 돌려준다 */
const emit = async (name: string, eventId: string = `evt_${randomUUID()}`): Promise<ReadonlyArray<number>> =>
    Promise.all([...remote.values()].filter((item) => item.name === name).map(async (item) =>
    {
        const body = JSON.stringify({ eventId, name, timestamp: new Date().toISOString(), data: { card: { id: "milk", title: "우유 사기" } }, cursor: null });

        return (await fetch(item.url, { method: "POST", headers: signed(item.secret, eventId, body, item.id), body })).status;
    }));

const STATUS: Readonly<Record<AppEventResult["kind"], number>> = { rejected: 401, challenge: 200, malformed: 422, ignored: 202, gone: 410, inactive: 409, duplicate: 200, ran: 202 };

/** 창의 콜백 창구와 같은 일을 한다 */
const callback = async (request: IncomingMessage, response: ServerResponse, appId: string, subscriptionId: string): Promise<void> =>
{
    const header = (key: string): string | null => (typeof request.headers[key] === "string" ? String(request.headers[key]) : null);
    const result = await receiveAppEvent(appId, subscriptionId, { headers: { id: header("webhook-id"), timestamp: header("webhook-timestamp"), signature: header("webhook-signature") }, body: await textOf(request) }, config);

    response.writeHead(STATUS[result.kind], { "content-type": "application/json" }).end(JSON.stringify(result.kind === "challenge" ? result.reply : { kind: result.kind }));
};

const mcp = async (request: IncomingMessage, response: ServerResponse, capable: boolean): Promise<void> =>
{
    const text = await textOf(request);
    const body: unknown = text === "" ? undefined : JSON.parse(text);

    if (capable && isRecord(body) && typeof body.method === "string" && body.method.startsWith("events/"))
    {
        const answer = await events(body.method, isRecord(body.params) ? body.params : {});

        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: body.id, ...answer }));

        return;
    }

    const mcpServer = new Server({ name: "test-app", version: "0" }, { capabilities: capable ? { tools: {}, extensions: { "io.modelcontextprotocol/events": {} } } : { tools: {} } });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });

    response.on("close", () =>
    {
        void transport.close();
        void mcpServer.close();
    });
    await mcpServer.connect(transport);
    await transport.handleRequest(request, response, body);
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-app-events-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    process.env.KERNEL_APPS = join(root, "apps.json");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));

    const places = { cwd: "/recorded/cwd", root: "/recorded/root" };
    const lines = [
        encodeLine({ kind: "header", version: 1, prompt: TODAY, model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0.0.0" }, places),
        ...[
            entry({ kind: "user.said", text: TODAY }),
            entry({ kind: "assistant.text", messageId: "m1", index: 0, text: "세 가지를 정리했어요." }),
            entry({ kind: "session.finished", subtype: "success", isError: false, costUsd: 0.01, durationMs: 10, turns: 1, usage }),
        ].map((line) => encodeLine(line, places)),
    ];

    writeFileSync(join(root, "recordings", "20261105-000000.jsonl"), `${lines.join("\n")}\n`);

    server = createServer((request, response) =>
    {
        const path = new URL(request.url ?? "/", "http://localhost").pathname;
        const [, appId = "", subscriptionId = ""] = /^\/api\/apps\/([^/]+)\/events\/([^/]+)$/.exec(path) ?? [];
        const work = appId === "" ? mcp(request, response, path === "/mcp") : callback(request, response, decodeURIComponent(appId), decodeURIComponent(subscriptionId));

        void work.catch((error: unknown) => response.writeHead(500).end(String(error)));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.OS_PUBLIC_URL = base;
    baseConfig = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);

    await installApp({ id: "test-app", name: "시험 앱", server: { url: `${base}/mcp` }, permissions: ["agent.wake"] }, baseConfig);
    await installApp({ id: "plain-app", name: "사건 없는 앱", server: { url: `${base}/plain/mcp` }, permissions: ["agent.wake"] }, baseConfig);
    await installApp({ id: "quiet-app", name: "권한 없는 앱", server: { url: `${base}/mcp` }, permissions: ["conversation.read"] }, baseConfig);
});

beforeEach(() =>
{
    config = { ...baseConfig, store: memoryStore() };
    remote.clear();
    verified.length = 0;
    unsubscribed.length = 0;
});

afterAll(async () =>
{
    forgetSessions();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_WORKSPACES", saved.workspaces], ["KERNEL_HOMES", saved.homes], ["KERNEL_APPS", saved.apps], ["OS_PUBLIC_URL", saved.publicUrl]] as const)
    {
        if (value === undefined)
        {
            delete process.env[name];
        }
        else
        {
            process.env[name] = value;
        }
    }
});

const deploy = async (initialMessage: string | undefined = TODAY): Promise<string> =>
{
    const agent = await createAgent(blankConfig("정리"), config, NINE);
    const deployment = await hire(agent.id, { name: "카드 정리", ...(initialMessage === undefined ? {} : { initialMessage }) }, config, NINE);

    return deployment?.id ?? "";
};

const settle = async (sessionId: string): Promise<ReadonlyArray<SessionEvent>> =>
{
    const seen: Array<SessionEvent> = [];

    await subscribe(sessionId, 0, (timed) => seen.push(timed.event), config);

    for (let tries = 0; tries < 200 && !seen.some((event) => event.kind === "session.finished" || event.kind === "session.failed"); tries += 1)
    {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }

    await flushSession(sessionId);

    return seen;
};

describe("앱 이벤트 구독", () =>
{
    it("앱이 사건을 낸다고 알리면 배포가 고른 사건을 구독하고, 앱이 콜백을 확인한 뒤 구독이 active 가 된다", async () =>
    {
        const deploymentId = await deploy();
        const result = await subscribeAppEvents("test-app", deploymentId, ["card.added"], config, NINE);
        const subscription = result.ok ? result.value : undefined;

        expect(subscription).toMatchObject({ appId: "test-app", deploymentId, eventNames: ["card.added"], status: "active", callbackUrl: `${base}/api/apps/test-app/events/${subscription?.id ?? ""}` });
        expect(subscription).not.toHaveProperty("secret");
        expect(verified).toEqual([{ url: subscription?.callbackUrl, ok: true }]);
        expect([...remote.values()].map((item) => [item.name, item.url])).toEqual([["card.added", subscription?.callbackUrl]]);
        expect((await config.store.getAppSubscription(config.tenantId, subscription?.id ?? ""))?.secret).toBe([...remote.values()][0]?.secret);
    });

    it("배포 화면은 설치한 앱마다 웹훅으로 받을 수 있는 사건과 이 배포의 구독을 보이고, 구독하지 못하는 앱은 까닭을 보인다", async () =>
    {
        const deploymentId = await deploy();

        await subscribeAppEvents("test-app", deploymentId, ["card.completed"], config, NINE);

        const choices = await appEventChoices(deploymentId, config);

        expect(choices?.find((choice) => choice.appId === "test-app")).toMatchObject({
            events: [{ name: "card.added", description: "카드가 생겼어요." }, { name: "card.completed" }],
            subscription: { eventNames: ["card.completed"], status: "active" },
        });
        expect(choices?.find((choice) => choice.appId === "plain-app")).toMatchObject({ events: [], unavailable: "unsupported" });
        expect(choices?.find((choice) => choice.appId === "quiet-app")).toMatchObject({ events: [], unavailable: "permission" });
        expect(await appEventChoices(randomUUID(), config)).toBeUndefined();
    });

    it("agent.wake 권한이 없는 앱 · 사건을 내지 않는 앱 · 앱이 내지 않는 이름 · 보관한 배포는 구독하지 못한다", async () =>
    {
        const deploymentId = await deploy();

        expect(await subscribeAppEvents("quiet-app", deploymentId, ["card.added"], config, NINE)).toEqual({ ok: false, reason: "permission" });
        expect(await subscribeAppEvents("plain-app", deploymentId, ["card.added"], config, NINE)).toEqual({ ok: false, reason: "unsupported" });
        expect(await subscribeAppEvents("test-app", deploymentId, ["card.polled"], config, NINE)).toEqual({ ok: false, reason: "unknown-event" });
        expect(await subscribeAppEvents("test-app", deploymentId, [], config, NINE)).toEqual({ ok: false, reason: "empty" });
        expect(await subscribeAppEvents("missing-app", deploymentId, ["card.added"], config, NINE)).toEqual({ ok: false, reason: "missing-app" });

        await setDeploymentStatus(deploymentId, "archive", config, NINE);

        expect(await subscribeAppEvents("test-app", deploymentId, ["card.added"], config, NINE)).toEqual({ ok: false, reason: "archived" });
        expect(await config.store.listAppSubscriptions(config.tenantId)).toEqual([]);
    });

    it("앱이 구독을 거절하면(콜백 확인 실패) 까닭을 돌려주고 새로 적은 구독을 지운다", async () =>
    {
        const deploymentId = await deploy();

        app.failNext = -32015;

        expect(await subscribeAppEvents("test-app", deploymentId, ["card.added"], config, NINE)).toEqual({ ok: false, reason: "callback" });
        expect(await config.store.listAppSubscriptions(config.tenantId)).toEqual([]);
    });

    it("구독을 바꾸면 더한 이름은 구독하고 뺀 이름은 앱에 끊으며, 끊으면 앱에 알리고 장부에서 지운다", async () =>
    {
        const deploymentId = await deploy();
        const first = await subscribeAppEvents("test-app", deploymentId, ["card.added"], config, NINE);
        const url = first.ok ? first.value.callbackUrl : "";
        const changed = await subscribeAppEvents("test-app", deploymentId, ["card.completed"], config, NINE);

        expect(changed).toMatchObject({ ok: true, value: { id: first.ok ? first.value.id : "", eventNames: ["card.completed"] } });
        expect([...remote.values()].map((item) => item.name)).toEqual(["card.completed"]);
        expect(unsubscribed).toEqual([`card.added ${url}`]);
        expect(await unsubscribeAppEvents("test-app", deploymentId, config)).toEqual({ acknowledged: true });
        expect(remote.size).toBe(0);
        expect(await config.store.listAppSubscriptions(config.tenantId)).toEqual([]);
        expect(await unsubscribeAppEvents("test-app", deploymentId, config)).toBeUndefined();
    });

    it("배포를 보관하거나 앱을 지우면 그 구독을 앱에 끊는다고 알리고 장부에서 지운다", async () =>
    {
        const kept = await deploy();
        const archived = await deploy();

        await subscribeAppEvents("test-app", kept, ["card.added"], config, NINE);
        await subscribeAppEvents("test-app", archived, ["card.added"], config, NINE);
        await setDeploymentStatus(archived, "archive", config, NINE);

        expect((await config.store.listAppSubscriptions(config.tenantId)).map((row) => row.deploymentId)).toEqual([kept]);
        expect(remote.size).toBe(1);

        await installApp({ id: "doomed-app", name: "지울 앱", server: { url: `${base}/mcp` }, permissions: ["agent.wake"] }, config);
        await subscribeAppEvents("doomed-app", kept, ["card.completed"], config, NINE);

        expect(await removeApp("doomed-app", config)).toBe(true);
        expect((await config.store.listAppSubscriptions(config.tenantId)).map((row) => row.appId)).toEqual(["test-app"]);
        expect([...remote.values()].map((item) => item.name)).toEqual(["card.added"]);
        expect(await removeApp("doomed-app", config)).toBe(false);
    });
});

describe("앱 이벤트로 깨우기", () =>
{
    it("구독한 사건이 오면 초기 메시지로 그 배포의 세션을 열고 사건을 app-event.json 으로 붙이며, 실행에 그 앱과 사건을 남긴다", async () =>
    {
        const deploymentId = await deploy();
        const subscribed = await subscribeAppEvents("test-app", deploymentId, ["card.added"], config);

        expect(await emit("card.added", "evt_milk")).toEqual([202]);

        const [run] = await deploymentRuns(deploymentId, config);

        expect(run).toMatchObject({
            trigger: "webhook",
            eventId: "test-app/evt_milk",
            status: "succeeded",
            source: { type: "app_event", appId: "test-app", appName: "시험 앱", event: "card.added", subscriptionId: subscribed.ok ? subscribed.value.id : "" },
        });

        const said = (await settle(run?.sessionId ?? "")).find((event) => event.kind === "user.said");

        expect(said).toMatchObject({ kind: "user.said", text: TODAY, attachments: [{ kind: "file", name: "app-event.json", mediaType: "application/json" }] });
    });

    it("같은 webhook-id 로 다시 온 사건은 실행을 다시 잡지 않고, 구독하지 않은 이름의 사건은 깨우지 않는다", async () =>
    {
        const deploymentId = await deploy();

        await subscribeAppEvents("test-app", deploymentId, ["card.added", "card.completed"], config);
        expect(await emit("card.added", "evt_twice")).toEqual([202]);
        expect(await emit("card.added", "evt_twice")).toEqual([200]);

        const subscription = (await config.store.listAppSubscriptions(config.tenantId))[0];

        await config.store.saveAppSubscription(config.tenantId, { ...(subscription ?? { id: "", appId: "", deploymentId, secret: "", status: "active" }), eventNames: ["card.added"], now: NINE.toISOString() });

        expect(await emit("card.completed")).toEqual([202]);
        expect((await deploymentRuns(deploymentId, config)).map((run) => run.eventId)).toEqual(["test-app/evt_twice"]);
        await settle((await deploymentRuns(deploymentId, config))[0]?.sessionId ?? "");
    });

    it("일시 중지한 배포는 앱 이벤트로 깨우지 않고, 앱의 agent.wake 권한을 거두면 그 구독의 사건은 받지 않는다", async () =>
    {
        const deploymentId = await deploy();

        await subscribeAppEvents("test-app", deploymentId, ["card.added"], config);
        await setDeploymentStatus(deploymentId, "pause", config);

        expect(await emit("card.added")).toEqual([409]);

        await setDeploymentStatus(deploymentId, "unpause", config);
        await installApp({ id: "test-app", name: "시험 앱", server: { url: `${base}/mcp` }, permissions: [] }, config);

        try
        {
            expect(await emit("card.added")).toEqual([410]);
        }
        finally
        {
            await installApp({ id: "test-app", name: "시험 앱", server: { url: `${base}/mcp` }, permissions: ["agent.wake"] }, config);
        }

        expect(await deploymentRuns(deploymentId, config)).toEqual([]);
    });
});

describe("콜백의 확인", () =>
{
    const SECRET = `whsec_${Buffer.alloc(32, 7).toString("base64")}`;

    const stored = async (status: "pending" | "active" = "active") =>
    {
        const deploymentId = await deploy();
        const subscription = await config.store.saveAppSubscription(config.tenantId, { id: randomUUID(), appId: "test-app", deploymentId, eventNames: ["card.added"], secret: SECRET, status, now: NINE.toISOString() });

        return { deploymentId, id: subscription?.id ?? "" };
    };

    const receive = (subscriptionId: string, body: string, options: { readonly appId?: string; readonly secret?: string; readonly at?: Date; readonly id?: string } = {}) =>
    {
        const headers = signed(options.secret ?? SECRET, options.id ?? "evt_1", body, subscriptionId, options.at ?? NINE);

        return receiveAppEvent(options.appId ?? "test-app", subscriptionId, { headers: { id: headers["webhook-id"] ?? null, timestamp: headers["webhook-timestamp"] ?? null, signature: headers["webhook-signature"] ?? null }, body }, config, NINE);
    };

    it("확인 요청은 서명이 맞아야 challenge 를 그대로 돌려주고, 구독을 보내는 중(pending)에도 답한다", async () =>
    {
        const { id } = await stored("pending");
        const body = JSON.stringify({ type: "verification", challenge: "c-1" });

        expect(await receive(id, body)).toEqual({ kind: "challenge", reply: { challenge: "c-1" } });
        expect(await receive(id, body, { secret: `whsec_${Buffer.alloc(32, 9).toString("base64")}` })).toEqual({ kind: "rejected" });
    });

    it("틀린 서명 · 5분 밖의 시각 · 다른 앱의 주소 · 없는 구독은 모두 같은 거절이다", async () =>
    {
        const { id } = await stored();
        const body = JSON.stringify({ eventId: "evt_1", name: "card.added", timestamp: NINE.toISOString(), data: {}, cursor: null });

        expect(await receive(id, body, { secret: `whsec_${Buffer.alloc(32, 9).toString("base64")}` })).toEqual({ kind: "rejected" });
        expect(await receive(id, body, { at: new Date(NINE.getTime() - 6 * 60_000) })).toEqual({ kind: "rejected" });
        expect(await receive(id, body, { appId: "plain-app" })).toEqual({ kind: "rejected" });
        expect(await receive(randomUUID(), body)).toEqual({ kind: "rejected" });
    });

    it("서명이 맞아도 읽지 못하는 본문은 malformed, 초안의 제어 알림은 받기만 하고, 보내는 중인 구독의 사건은 깨우지 않는다", async () =>
    {
        const active = await stored();
        const pending = await stored("pending");
        const event = JSON.stringify({ eventId: "evt_1", name: "card.added", timestamp: NINE.toISOString(), data: {}, cursor: null });

        expect(await receive(active.id, "{")).toEqual({ kind: "malformed" });
        expect(await receive(active.id, JSON.stringify({ type: "terminated", error: { code: -32024, message: "x" } }))).toEqual({ kind: "ignored", reason: "control" });
        expect(await receive(pending.id, event)).toEqual({ kind: "ignored", reason: "not-subscribed" });
        expect(await deploymentRuns(pending.deploymentId, config)).toEqual([]);
    });
});
