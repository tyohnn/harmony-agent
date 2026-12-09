import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { blankConfig, memoryStore, triggerTitle, type TriggerTemplate } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { removeApp } from "./app-events";
import { installApp } from "./apps";
import { channelFeed } from "./channels";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, systemKernel, type KernelConfig } from "./config";
import { signHook } from "./hooks";
import { whenIdle } from "./idle";
import { createAgent, hire } from "./instances";
import { changeProjectTrigger, projectTriggers } from "./project-triggers";
import { inviteToProject, removeFromProject } from "./projects";
import { projectInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";
import { receiveTriggerAppEvent, triggerEventChoices, type TriggerAppEventResult } from "./trigger-app-events";
import { setDeploymentStatus } from "./wake";

/**
 * 프로젝트의 앱 이벤트 트리거(2026-11-18). 에이전트 정의의 앱 이벤트가 프로젝트의 트리거로 복사되고, 그 줄을 켜면 앱에 MCP Events 구독을 신청하며,
 * 앱이 서명해 보낸 이벤트가 그 줄의 에이전트를 그 줄의 말로 실행해 프로젝트의 스레드 세션을 연다.
 *
 * 앱 서버는 이 테스트가 띄우는 작은 HTTP 서버다. `initialize` 는 SDK 서버가, SDK 에 없는 `events/*` 는 JSON-RPC 를 그대로 읽어 답한다.
 * 같은 서버가 창의 콜백(`/api/triggers/<줄>/app-events`)도 맡아 받은 바이트를 `receiveTriggerAppEvent` 에 넘긴다. 턴은 테이프로 재생한다.
 *
 * ⚠ 앱이 보내는 서명의 시각은 벽시계다. 시계를 넣어 재는 것(오래된 시각)은 `receiveTriggerAppEvent` 를 바로 호출해 잰다.
 */
const CARD = "새 카드를 읽고 할 일을 정리해 줘";
const HIRED = new Date("2026-11-04T00:00:00.000Z");
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;

let temp: TempRoot;
let base = "";
let server: HttpServer;
let config: KernelConfig;
let system: KernelConfig;
let projectId = "";
const savedUrl = process.env.OS_PUBLIC_URL;

interface Remote
{
    readonly name: string;
    readonly url: string;
    readonly secret: string;
}

/** 앱 서버가 들고 있는 구독. 키는 「이름 콜백」이다(MCP Events 는 이름 · 인자 · 콜백으로 구독을 가린다) */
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

const signed = (secret: string, id: string, body: string, at: Date = new Date()): Record<string, string> =>
{
    const timestamp = String(Math.floor(at.getTime() / 1000));

    return { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": signHook(secret, id, timestamp, body) };
};

/** 앱 서버가 콜백을 확인한다. 한 번만 쓰는 challenge 를 서명해 보내고, 같은 값이 돌아와야 구독을 받는다 */
const verify = async (url: string, secret: string): Promise<boolean> =>
{
    const challenge = randomUUID();
    const body = JSON.stringify({ type: "verification", challenge });
    const response = await fetch(url, { method: "POST", headers: signed(secret, `msg_verification_${randomUUID()}`, body), body });
    const reply: unknown = response.ok ? await response.json() : undefined;
    const ok = isRecord(reply) && reply.challenge === challenge;

    verified.push({ url, ok });

    return ok;
};

const EVENTS = [
    { name: "card.added", description: "카드가 생겼어요.", delivery: ["webhook"] },
    { name: "card.completed", delivery: ["webhook"] },
    { name: "card.polled", delivery: ["poll"] },
];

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
            const failure = app.failNext;

            app.failNext = undefined;

            if (failure !== undefined || delivery.mode !== "webhook" || !secret.startsWith("whsec_") || !(await verify(url, secret)))
            {
                return { error: { code: failure ?? -32015, message: "콜백을 확인하지 못했어요." } };
            }

            remote.set(`${name} ${url}`, { name, url, secret });

            return { result: { id: `sub_${randomUUID()}`, refreshBefore: null, cursor: null, truncated: false } };
        }
        case "events/unsubscribe":
            remote.delete(`${name} ${url}`);
            unsubscribed.push(`${name} ${url}`);

            return { result: {} };
        default:
            return { error: { code: -32601, message: "Method not found" } };
    }
};

/** 앱이 이벤트를 낸다. 그 이름을 구독한 콜백마다 서명해 보내고 답의 상태를 돌려준다 */
const emit = async (name: string, eventId: string = `evt_${randomUUID()}`): Promise<ReadonlyArray<number>> =>
    Promise.all([...remote.values()].filter((item) => item.name === name).map(async (item) =>
    {
        const body = JSON.stringify({ eventId, name, timestamp: new Date().toISOString(), data: { card: { id: "milk", title: "우유 사기" } }, cursor: null });

        return (await fetch(item.url, { method: "POST", headers: signed(item.secret, eventId, body), body })).status;
    }));

const STATUS: Readonly<Record<TriggerAppEventResult["kind"], number>> = { rejected: 401, challenge: 200, malformed: 422, ignored: 202, gone: 410, disabled: 409, inactive: 409, duplicate: 200, ran: 202, failed: 500 };

const ran: Array<string> = [];

/** 창의 콜백 창구와 같은 일을 한다. 사람 없이 들어오는 길이라 조직의 시스템으로 호출한다 */
const callback = async (request: IncomingMessage, response: ServerResponse, triggerId: string): Promise<void> =>
{
    const header = (key: string): string | null => (typeof request.headers[key] === "string" ? String(request.headers[key]) : null);
    const result = await receiveTriggerAppEvent(triggerId, { headers: { id: header("webhook-id"), timestamp: header("webhook-timestamp"), signature: header("webhook-signature") }, body: await textOf(request) }, system);

    if (result.kind === "ran")
    {
        ran.push(result.sessionId);
    }

    response.writeHead(STATUS[result.kind], { "content-type": "application/json" }).end(JSON.stringify(result.kind === "challenge" ? result.reply : result));
};

const mcp = async (request: IncomingMessage, response: ServerResponse, capable: boolean): Promise<void> =>
{
    const text = await textOf(request);
    const body: unknown = text === "" ? undefined : JSON.parse(text);

    if (capable && isRecord(body) && typeof body.method === "string" && body.method.startsWith("events/"))
    {
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: body.id, ...(await events(body.method, isRecord(body.params) ? body.params : {})) }));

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
    temp = tempRoot("kernel-trigger-app-events-", [{ prompt: CARD, result: "정리했어요." }]);
    server = createServer((request, response) =>
    {
        const path = new URL(request.url ?? "/", "http://localhost").pathname;
        const [, triggerId = ""] = /^\/api\/triggers\/([^/]+)\/app-events$/.exec(path) ?? [];
        const work = triggerId === "" ? mcp(request, response, path === "/mcp") : callback(request, response, decodeURIComponent(triggerId));

        void work.catch((error: unknown) => response.writeHead(500).end(String(error)));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.OS_PUBLIC_URL = base;
});

// ⚠ 설치한 앱은 DB 에 있어서 테스트마다 새 DB 에 다시 설치한다
beforeEach(async () =>
{
    config = { ...temp.config, store: memoryStore() };
    system = systemKernel(config.tenantId, "app-event", config);
    await ensureTenant(config);
    projectId = (await projectInLedger("출시", config, { now: HIRED })).id;
    await installApp({ id: "test-app", name: "시험 앱", server: { url: `${base}/mcp` }, permissions: ["agent.wake"] }, config);
    await installApp({ id: "plain-app", name: "이벤트 없는 앱", server: { url: `${base}/plain/mcp` }, permissions: ["agent.wake"] }, config);
    await installApp({ id: "quiet-app", name: "권한 없는 앱", server: { url: `${base}/mcp` }, permissions: ["conversation.read"] }, config);
    remote.clear();
    verified.length = 0;
    unsubscribed.length = 0;
    ran.length = 0;
});

afterAll(async () =>
{
    await new Promise<void>((resolve) => server.close(() => resolve()));
    temp.cleanup();

    if (savedUrl === undefined)
    {
        delete process.env.OS_PUBLIC_URL;
    }
    else
    {
        process.env.OS_PUBLIC_URL = savedUrl;
    }
});

const cardAdded = (appId = "test-app", event = "card.added"): TriggerTemplate => ({ kind: "app_event", app_id: appId, event, message: CARD });

/** 앱 이벤트 트리거를 든 에이전트를 세워 프로젝트에 더하고, 그 줄을 돌려준다 */
const seated = async (name: string, triggers: ReadonlyArray<TriggerTemplate> = [cardAdded()]) =>
{
    const agent = await createAgent({ ...blankConfig(name), triggers }, config, HIRED);
    const instance = await hire(agent.id, { name }, config, HIRED);
    const instanceId = instance?.id ?? "";

    await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);

    const rows = (await projectTriggers(projectId, config))?.triggers.filter((row) => row.instanceId === instanceId) ?? [];

    return { instanceId, row: rows[0], rows };
};

const turnOn = async (triggerId: string) => changeProjectTrigger(projectId, triggerId, { enabled: true }, config, HIRED);

const callbackOf = (triggerId: string): string => `${base}/api/triggers/${triggerId}/app-events`;

describe("프로젝트의 앱 이벤트 트리거", () =>
{
    it("에이전트를 프로젝트에 더하면 에이전트 정의의 앱 이벤트도 프로젝트의 트리거로 복사된다", async () =>
    {
        const { instanceId, rows } = await seated("카드 정리", [cardAdded(), { kind: "webhook", message: CARD }]);

        expect(rows).toEqual([
            expect.objectContaining({ projectId, instanceId, kind: "app_event", appId: "test-app", eventName: "card.added", message: CARD, enabled: false, fromTemplate: true, agentName: "카드 정리" }),
            expect.objectContaining({ kind: "webhook", enabled: true }),
        ]);
        expect(rows[0]).not.toHaveProperty("subscription");
        expect(remote.size).toBe(0);
    });

    it("프로젝트의 앱 이벤트 트리거를 켜면 앱에 구독을 신청하고, 끄거나 에이전트를 빼면 구독을 뗀다", async () =>
    {
        const { instanceId, row } = await seated("카드 정리");
        const id = row?.id ?? "";

        expect(await turnOn(id)).toMatchObject({ kind: "saved", trigger: { enabled: true, subscription: "active" } });
        expect(verified).toEqual([{ url: callbackOf(id), ok: true }]);
        expect([...remote.values()].map((item) => [item.name, item.url])).toEqual([["card.added", callbackOf(id)]]);
        expect([...remote.values()][0]?.secret).toBe(await config.store.getProjectTriggerSecret(config.tenantId, id));
        expect(JSON.stringify(await projectTriggers(projectId, config))).not.toContain("whsec_");

        expect(await changeProjectTrigger(projectId, id, { enabled: false }, config, HIRED)).toMatchObject({ kind: "saved", trigger: { enabled: false } });
        expect(await config.store.getProjectTrigger(config.tenantId, id)).not.toHaveProperty("subscription");
        expect(unsubscribed).toEqual([`card.added ${callbackOf(id)}`]);
        expect(remote.size).toBe(0);

        await turnOn(id);
        expect(remote.size).toBe(1);
        await removeFromProject(projectId, { type: "instance", instanceId }, config);
        expect(remote.size).toBe(0);
        expect(await config.store.getProjectTrigger(config.tenantId, id)).toBeUndefined();
    });

    it("앱이 구독을 받지 않으면 줄은 꺼진 채로 남고 이유를 돌려준다: 권한이 없는 앱 · 이벤트를 내지 않는 앱 · 앱이 내지 않는 이름 · 콜백 확인 실패", async () =>
    {
        const { rows } = await seated("안 되는 줄", [cardAdded("quiet-app"), cardAdded("plain-app"), cardAdded("test-app", "card.polled"), cardAdded("missing-app"), cardAdded()]);
        const reasons = await Promise.all(rows.slice(0, 4).map(async (row) => turnOn(row.id)));

        app.failNext = -32015;

        expect([...reasons, await turnOn(rows[4]?.id ?? "")]).toEqual([
            { kind: "unsubscribed", reason: "permission" },
            { kind: "unsubscribed", reason: "unsupported" },
            { kind: "unsubscribed", reason: "unknown-event" },
            { kind: "unsubscribed", reason: "missing-app" },
            { kind: "unsubscribed", reason: "callback" },
        ]);
        expect((await config.store.listProjectTriggers(config.tenantId, projectId)).map((row) => [row.enabled, row.subscription])).toEqual(rows.map(() => [false, undefined]));
    });

    it("에이전트 정의가 고를 앱의 이벤트는 설치한 앱의 events/list 에서 웹훅으로 받는 이름만 설명과 함께 오고, 설치하지 않은 앱 · 이벤트를 내지 않는 앱 · 닿지 않는 앱은 이유다", async () =>
    {
        await installApp({ id: "far-app", name: "닿지 않는 앱", server: { url: "http://127.0.0.1:9/mcp" }, permissions: ["agent.wake"] }, config);

        expect(await triggerEventChoices("test-app", config)).toEqual({ ok: true, canWake: true, events: [{ name: "card.added", description: "카드가 생겼어요." }, { name: "card.completed" }] });
        expect(await Promise.all(["missing-app", "plain-app", "far-app"].map(async (appId) => triggerEventChoices(appId, config)))).toEqual([
            { ok: false, reason: "missing-app" },
            { ok: false, reason: "unsupported" },
            { ok: false, reason: "unreachable" },
        ]);
        expect(remote.size).toBe(0);
    });

    it("에이전트 실행 권한이 없는 앱도 이벤트 목록은 읽어 오고, 그 권한을 받기 전에는 에이전트를 깨울 수 없다고 함께 알린다", async () =>
    {
        expect(await triggerEventChoices("quiet-app", config)).toEqual({ ok: true, canWake: false, events: [{ name: "card.added", description: "카드가 생겼어요." }, { name: "card.completed" }] });
        expect(remote.size).toBe(0);
    });

    it("앱 이벤트는 그 줄의 에이전트를 그 줄의 말로 실행하고, 그 세션은 채널 본문에 글 없이 프로젝트의 「세션」 탭에 선다", async () =>
    {
        const { instanceId, row } = await seated("카드 정리");

        await turnOn(row?.id ?? "");

        expect(await emit("card.added", "evt_milk")).toEqual([202]);
        expect(await emit("card.added", "evt_milk")).toEqual([200]);
        expect(await emit("card.completed")).toEqual([]);

        const [sessionId = ""] = ran;

        await whenIdle(sessionId);

        const session = await config.store.getSession(config.tenantId, sessionId);
        const said = (await config.store.readEvents(sessionId)).flatMap((entry) => (entry.kind === "event" ? [entry.event] : [])).find((event) => event.kind === "user.said");

        expect(session).toMatchObject({ instanceId, projectId, header: { prompt: CARD } });
        expect(session).not.toHaveProperty("openedBy");
        expect(said).toMatchObject({ text: CARD, attachments: [{ kind: "file", name: "app-event.json", mediaType: "application/json" }] });

        // ⚠ 2026-12-09 부터 채널 본문에 뿌리 글을 남기지 않고, 스레드는 「세션」 탭의 줄로만 선다
        const feed = await channelFeed({ kind: "project", projectId }, config);

        expect(feed?.sessions.find((line) => line.sessionId === sessionId)).toMatchObject({ instanceId, agent: "카드 정리", title: triggerTitle(CARD) });
        expect(feed?.posts.some((post) => post.text === CARD)).toBe(false);
    });

    it("꺼 둔 줄 · 권한을 거둔 앱의 이벤트는 실행하지 않는다", async () =>
    {
        const { row } = await seated("카드 정리");
        const id = row?.id ?? "";

        await turnOn(id);

        const [subscribed] = [...remote.values()];
        const body = JSON.stringify({ eventId: "evt_off", name: "card.added", timestamp: new Date().toISOString(), data: {}, cursor: null });
        const send = async (eventId: string) => (await fetch(callbackOf(id), { method: "POST", headers: signed(subscribed?.secret ?? "", eventId, body), body })).status;

        await changeProjectTrigger(projectId, id, { enabled: false }, config, HIRED);
        expect(await send("evt_off")).toBe(409);

        await turnOn(id);
        await installApp({ id: "test-app", name: "시험 앱", server: { url: `${base}/mcp` }, permissions: [] }, config);
        expect(await send("evt_revoked")).toBe(410);
        expect(ran).toEqual([]);
    });

    it("앱을 삭제하거나 고용한 에이전트를 보관하면 그 앱 이벤트 줄을 앱에서 떼고 끈다", async () =>
    {
        const kept = await seated("남을 이");
        const archived = await seated("보관할 이");

        await installApp({ id: "doomed-app", name: "삭제할 앱", server: { url: `${base}/mcp` }, permissions: ["agent.wake"] }, config);

        const doomed = await seated("삭제될 앱의 이", [cardAdded("doomed-app", "card.completed")]);

        await Promise.all([kept, archived, doomed].map(async (seat) => turnOn(seat.row?.id ?? "")));
        expect(remote.size).toBe(3);

        await setDeploymentStatus(archived.instanceId, "archive", config, HIRED);
        expect(await removeApp("doomed-app", config)).toBe(true);

        const rows = await config.store.listProjectTriggers(config.tenantId, projectId);

        expect(rows.map((row) => [row.instanceId, row.enabled, row.subscription])).toEqual([
            [kept.instanceId, true, "active"],
            [archived.instanceId, false, undefined],
            [doomed.instanceId, false, undefined],
        ]);
        expect([...remote.values()].map((item) => item.url)).toEqual([callbackOf(kept.row?.id ?? "")]);
    });

    it("두 사람: 앱 이벤트 줄은 프로젝트를 만든 사람이 추가한 앱으로 구독한다 — 다른 조직원만 추가한 앱이면 missing-app 이고, 다른 조직원이 같은 앱을 빼도 만든 사람의 줄은 남는다(2026-11-18)", async () =>
    {
        const colleague = kernelFor(config.tenantId, COLLEAGUE, config);

        await config.store.ensureMember(config.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
        await installApp({ id: "their-app", name: "동료의 앱", server: { url: `${base}/mcp` }, permissions: ["agent.wake"] }, colleague);
        await installApp({ id: "test-app", name: "시험 앱", server: { url: `${base}/mcp` }, permissions: ["agent.wake"] }, colleague);

        const { rows } = await seated("두 사람의 앱", [cardAdded("their-app"), cardAdded()]);

        expect(await turnOn(rows[0]?.id ?? "")).toEqual({ kind: "unsubscribed", reason: "missing-app" });
        expect(await turnOn(rows[1]?.id ?? "")).toMatchObject({ kind: "saved", trigger: { subscription: "active" } });

        expect(await removeApp("test-app", colleague)).toBe(true);
        expect(await config.store.getProjectTrigger(config.tenantId, rows[1]?.id ?? "")).toMatchObject({ enabled: true, subscription: "active" });
    });
});

describe("앱 이벤트 트리거의 콜백", () =>
{
    const receive = async (triggerId: string, body: string, options: { readonly secret?: string; readonly at?: Date; readonly id?: string } = {}) =>
    {
        const secret = options.secret ?? (await config.store.getProjectTriggerSecret(config.tenantId, triggerId)) ?? "";
        const headers = signed(secret, options.id ?? "evt_1", body, options.at ?? new Date());

        return receiveTriggerAppEvent(triggerId, { headers: { id: headers["webhook-id"] ?? null, timestamp: headers["webhook-timestamp"] ?? null, signature: headers["webhook-signature"] ?? null }, body }, system);
    };

    const event = JSON.stringify({ eventId: "evt_1", name: "card.added", timestamp: new Date().toISOString(), data: {}, cursor: null });

    it("확인 요청은 서명이 맞아야 challenge 를 그대로 돌려주고, 구독을 신청하는 중(pending)에도 답한다", async () =>
    {
        const { row } = await seated("카드 정리");
        const id = row?.id ?? "";

        await config.store.setProjectTriggerSecret(config.tenantId, id, `whsec_${Buffer.alloc(32, 7).toString("base64")}`);
        await config.store.setTriggerSubscription(config.tenantId, id, "pending");

        const body = JSON.stringify({ type: "verification", challenge: "c-1" });

        expect(await receive(id, body)).toEqual({ kind: "challenge", reply: { challenge: "c-1" } });
        expect(await receive(id, body, { secret: `whsec_${Buffer.alloc(32, 9).toString("base64")}` })).toEqual({ kind: "rejected" });
    });

    it("틀린 서명 · 5분 밖의 시각 · 없는 줄 · 비밀이 없는 줄 · 앱 이벤트가 아닌 줄은 모두 같은 거절이다", async () =>
    {
        const { rows } = await seated("카드 정리", [cardAdded(), { kind: "webhook", message: CARD }]);
        const [appRow, hookRow] = rows;

        expect(await receive(appRow?.id ?? "", event, { secret: `whsec_${Buffer.alloc(32, 9).toString("base64")}` })).toEqual({ kind: "rejected" });

        await turnOn(appRow?.id ?? "");

        expect(await receive(appRow?.id ?? "", event, { at: new Date(Date.now() - 6 * 60_000) })).toEqual({ kind: "rejected" });
        expect(await receive(appRow?.id ?? "", event, { secret: `whsec_${Buffer.alloc(32, 9).toString("base64")}` })).toEqual({ kind: "rejected" });
        expect(await receive(randomUUID(), event, { secret: `whsec_${Buffer.alloc(32, 9).toString("base64")}` })).toEqual({ kind: "rejected" });

        await config.store.setProjectTriggerSecret(config.tenantId, hookRow?.id ?? "", `whsec_${Buffer.alloc(32, 8).toString("base64")}`);

        expect(await receive(hookRow?.id ?? "", event)).toEqual({ kind: "rejected" });
    });

    it("서명이 맞아도 읽지 못하는 본문은 malformed, 초안의 제어 알림은 받기만 하고, 구독이 active 가 아니거나 줄의 이벤트가 아닌 이름은 실행하지 않는다", async () =>
    {
        const { row } = await seated("카드 정리");
        const id = row?.id ?? "";

        await turnOn(id);

        expect(await receive(id, "{")).toEqual({ kind: "malformed" });
        expect(await receive(id, JSON.stringify({ type: "terminated", error: { code: -32024, message: "x" } }))).toEqual({ kind: "ignored", reason: "control" });
        expect(await receive(id, JSON.stringify({ eventId: "evt_2", name: "card.completed", timestamp: new Date().toISOString(), data: {}, cursor: null }))).toEqual({ kind: "ignored", reason: "not-subscribed" });

        await config.store.setTriggerSubscription(config.tenantId, id, "pending");

        expect(await receive(id, event)).toEqual({ kind: "ignored", reason: "not-subscribed" });
        expect(ran).toEqual([]);
    });
});
