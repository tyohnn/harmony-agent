import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { memoryStore } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// ⚠ 시스템 도구 목록을 먼저 읽는다. 다른 커널 모듈을 먼저 읽으면 도구 묶음 사이의 고리가 덜 선 채 읽힌다
import "../system-tools/index";
import { removeApp } from "../app-events";
import { installApp } from "../apps";
import { ensureTenant, LOCAL_USER, systemKernel, type KernelConfig } from "../config";
import { signHook } from "../hooks";
import { openBoard } from "../testing/board";
import { hireInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";

import { receiveWorkflowAppEvent, type WorkflowAppEventResult } from "./app-events";
import { installWorkflowLauncher } from "./execute";
import { deployProjectWorkflow, switchProjectWorkflow } from "./projects";

/**
 * 워크플로의 앱 이벤트 트리거의 시나리오(2026-11-27). 올리면 코드의 `appEvent()` 마다 앱에 MCP Events 구독을 신청하고, 앱이 서명해 보낸 이벤트가 실행을 연다.
 *
 * 앱 서버는 이 시험이 띄우는 작은 HTTP 서버다. `initialize` 는 SDK 서버가, SDK 에 없는 `events/*` 는 JSON-RPC 를 그대로 읽어 답한다.
 * 같은 서버가 창의 콜백(`/api/workflows/<워크플로>/app-events/<구독>`)도 맡아 받은 바이트를 `receiveWorkflowAppEvent` 에 넘긴다.
 * ⚠ 이 시험은 실행을 여는 데까지만 잰다. 실행은 붙들어 둔다(돌리기는 `execute.test.ts`).
 */
const ME = { userId: LOCAL_USER.id, name: LOCAL_USER.name };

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

/** 앱 서버가 들고 있는 구독. 키는 「이름 콜백」이다 */
const remote = new Map<string, Remote>();
const unsubscribed: Array<string> = [];
const opened: Array<WorkflowAppEventResult> = [];

const EVENTS = [
    { name: "card.added", description: "카드가 생겼어요.", delivery: ["webhook"] },
    { name: "card.completed", delivery: ["webhook"] },
];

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

/** 앱 서버가 콜백을 확인한다. challenge 를 서명해 보내고 같은 값이 돌아와야 구독을 받는다 */
const verify = async (url: string, secret: string): Promise<boolean> =>
{
    const challenge = randomUUID();
    const body = JSON.stringify({ type: "verification", challenge });
    const response = await fetch(url, { method: "POST", headers: signed(secret, `msg_verification_${randomUUID()}`, body), body });
    const reply: unknown = response.ok ? await response.json() : undefined;

    return isRecord(reply) && reply.challenge === challenge;
};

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

            if (delivery.mode !== "webhook" || !secret.startsWith("whsec_") || !(await verify(url, secret)))
            {
                return { error: { code: -32015, message: "콜백을 확인하지 못했어요." } };
            }

            remote.set(`${name} ${url}`, { name, url, secret });

            return { result: { id: `sub_${randomUUID()}`, refreshBefore: null, cursor: null, truncated: false } };
        }
        case "events/unsubscribe":
            remote.delete(`${name} ${url}`);
            unsubscribed.push(name);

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

const STATUS: Readonly<Record<WorkflowAppEventResult["kind"], number>> = { rejected: 401, challenge: 200, malformed: 422, ignored: 202, gone: 410, disabled: 409, busy: 429, duplicate: 200, ran: 202 };

/** 창의 콜백 창구와 같은 일을 한다. 사람 없이 들어오는 길이라 조직의 시스템으로 호출한다 */
const callback = async (request: IncomingMessage, response: ServerResponse, workflowId: string, subscriptionId: string): Promise<void> =>
{
    const header = (key: string): string | null => (typeof request.headers[key] === "string" ? String(request.headers[key]) : null);
    const result = await receiveWorkflowAppEvent(workflowId, subscriptionId, { headers: { id: header("webhook-id"), timestamp: header("webhook-timestamp"), signature: header("webhook-signature") }, body: await textOf(request) }, system);

    if (result.kind !== "challenge")
    {
        opened.push(result);
    }

    response.writeHead(STATUS[result.kind], { "content-type": "application/json" }).end(JSON.stringify(result.kind === "challenge" ? result.reply : { kind: result.kind }));
};

const mcp = async (request: IncomingMessage, response: ServerResponse): Promise<void> =>
{
    const text = await textOf(request);
    const body: unknown = text === "" ? undefined : JSON.parse(text);

    if (isRecord(body) && typeof body.method === "string" && body.method.startsWith("events/"))
    {
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: body.id, ...(await events(body.method, isRecord(body.params) ? body.params : {})) }));

        return;
    }

    const mcpServer = new Server({ name: "test-app", version: "0" }, { capabilities: { tools: {}, extensions: { "io.modelcontextprotocol/events": {} } } });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });

    response.on("close", () =>
    {
        void transport.close();
        void mcpServer.close();
    });
    await mcpServer.connect(transport);
    await transport.handleRequest(request, response, body);
};

const source = (triggers: string): string => `import { appEvent, defineWorkflow } from "@harmony/workflow";

export default defineWorkflow({
    name: "카드 정리",
    triggers: [${triggers}],
    async run(ctx)
    {
        return ctx.input;
    },
});
`;

const deploy = async (triggers: string) =>
{
    const outcome = await deployProjectWorkflow(projectId, source(triggers), ME.userId, config);
    if (outcome.kind !== "ok")
    {
        throw new Error(`올리지 못했다: ${JSON.stringify(outcome)}`);
    }

    return outcome;
};

const ADDED = "appEvent(\"test-app\", \"card.added\")";

beforeAll(async () =>
{
    installWorkflowLauncher(async () => undefined);
    temp = tempRoot("kernel-workflow-app-events-");
    server = createServer((request, response) =>
    {
        const path = new URL(request.url ?? "/", "http://localhost").pathname;
        const [, workflowId = "", subscriptionId = ""] = /^\/api\/workflows\/([^/]+)\/app-events\/([^/]+)$/.exec(path) ?? [];
        const work = workflowId === "" ? mcp(request, response) : callback(request, response, decodeURIComponent(workflowId), decodeURIComponent(subscriptionId));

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
    projectId = (await openBoard(config, "카드", { coordinator: await hireInLedger(config, "카드 코디네이터"), invitees: [] }, ME)).scope.projectId;
    await installApp({ id: "test-app", name: "시험 앱", server: { url: `${base}/mcp` }, permissions: ["agent.wake"] }, config);
    await installApp({ id: "quiet-app", name: "권한 없는 앱", server: { url: `${base}/mcp` }, permissions: ["conversation.read"] }, config);
    remote.clear();
    unsubscribed.length = 0;
    opened.length = 0;
});

afterAll(async () =>
{
    installWorkflowLauncher(undefined);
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

describe("워크플로의 앱 이벤트 트리거", () =>
{
    it("올리면 지금 버전의 appEvent 마다 앱에 구독을 신청하고, 앱이 이벤트를 보내면 data 를 입력으로 실행을 app_event 로 연다", async () =>
    {
        const { workflow, unsubscribed: failed } = await deploy(ADDED);

        expect(failed).toEqual([]);
        expect(await config.store.listWorkflowAppSubscriptions(config.tenantId, workflow.id)).toMatchObject([{ appId: "test-app", event: "card.added", status: "active" }]);
        expect([...remote.values()].map((item) => item.url)).toEqual([expect.stringContaining(`/api/workflows/${workflow.id}/app-events/`)]);

        expect(await emit("card.added", "evt_1")).toEqual([202]);
        expect(opened).toMatchObject([
            { kind: "ran", run: { workflowId: workflow.id, startedBy: "app_event", triggerKey: "app_event/evt_1", input: { trigger: "app_event", app: "test-app", event: "card.added", data: { card: { id: "milk", title: "우유 사기" } } } } },
        ]);
    });

    it("같은 webhook-id 의 앱 이벤트는 실행을 한 번만 연다", async () =>
    {
        const { workflow } = await deploy(ADDED);

        expect(await emit("card.added", "evt_1")).toEqual([202]);
        expect(await emit("card.added", "evt_1")).toEqual([200]);
        expect(opened.map((item) => item.kind)).toEqual(["ran", "duplicate"]);
        expect(await config.store.listWorkflowRuns(config.tenantId, workflow.id, 10)).toHaveLength(1);
    });

    it("다시 올려 appEvent 를 바꾸면 빠진 이름의 구독을 앱에서 떼고 새 이름을 신청한다", async () =>
    {
        const { workflow } = await deploy(ADDED);

        await deploy("appEvent(\"test-app\", \"card.completed\")");

        expect(unsubscribed).toEqual(["card.added"]);
        expect((await config.store.listWorkflowAppSubscriptions(config.tenantId, workflow.id)).map((row) => row.event)).toEqual(["card.completed"]);
        expect(await emit("card.added")).toEqual([]);
        expect(await emit("card.completed")).toEqual([202]);
    });

    it("끄면 앱에서 구독을 떼고 그 콜백은 거절하며, 다시 켜면 새로 신청한다", async () =>
    {
        const { workflow } = await deploy(ADDED);
        const [before] = [...remote.values()];

        await switchProjectWorkflow(projectId, workflow.id, false, config);

        expect(unsubscribed).toEqual(["card.added"]);
        expect(await config.store.listWorkflowAppSubscriptions(config.tenantId, workflow.id)).toEqual([]);

        const body = JSON.stringify({ eventId: "evt_late", name: "card.added", timestamp: new Date().toISOString(), data: {} });
        const late = await fetch(before?.url ?? "", { method: "POST", headers: signed(before?.secret ?? "", "evt_late", body), body });

        expect(late.status).toBe(401);
        expect(await switchProjectWorkflow(projectId, workflow.id, true, config)).toMatchObject({ workflow: { enabled: true }, unsubscribed: [] });
        expect(await emit("card.added")).toEqual([202]);
    });

    it("agent.wake 가 없는 앱 · 앱이 내지 않는 이벤트는 올리기는 되고 신청하지 못한 까닭을 unsubscribed 로 알리며 구독을 두지 않는다", async () =>
    {
        const { workflow, unsubscribed: failed } = await deploy(`appEvent("quiet-app", "card.added"), appEvent("test-app", "card.moved")`);

        expect(failed).toEqual([
            { app: "quiet-app", event: "card.added", reason: "permission" },
            { app: "test-app", event: "card.moved", reason: "unknown-event" },
        ]);
        expect(await config.store.listWorkflowAppSubscriptions(config.tenantId, workflow.id)).toEqual([]);
    });

    it("틀린 서명 · 다른 워크플로의 구독 번호는 같은 거절이고, 실행 주체가 앱을 지우면 gone 이다", async () =>
    {
        const { workflow } = await deploy(ADDED);
        const [row] = await config.store.listWorkflowAppSubscriptions(config.tenantId, workflow.id);
        const found = await config.store.getWorkflowAppSubscription(config.tenantId, row?.id ?? "");
        const body = JSON.stringify({ eventId: "evt_x", name: "card.added", timestamp: new Date().toISOString(), data: {} });
        const headers = (secret: string) =>
        {
            const sent = signed(secret, "evt_x", body);

            return { id: sent["webhook-id"] ?? null, timestamp: sent["webhook-timestamp"] ?? null, signature: sent["webhook-signature"] ?? null };
        };

        expect(await receiveWorkflowAppEvent(workflow.id, row?.id ?? "", { headers: headers("whsec_dGxsbA=="), body }, system)).toEqual({ kind: "rejected" });
        expect(await receiveWorkflowAppEvent(randomUUID(), row?.id ?? "", { headers: headers(found?.secret ?? ""), body }, system)).toEqual({ kind: "rejected" });

        await removeApp("test-app", config);

        expect(await receiveWorkflowAppEvent(workflow.id, row?.id ?? "", { headers: headers(found?.secret ?? ""), body }, system)).toEqual({ kind: "gone" });
        expect(await config.store.listWorkflowRuns(config.tenantId, workflow.id, 10)).toEqual([]);
    });
});
