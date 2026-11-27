import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { blankEnvironmentDraft, type WorkflowRun as RunRecord, type WorkflowStep } from "@os-playground/agents";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

// ⚠ 시스템 도구 목록을 먼저 읽는다. 다른 커널 모듈을 먼저 읽으면 도구 묶음 사이의 고리가 덜 선 채 읽힌다
import { SYSTEM_TOOLS } from "../system-tools/index";
import { installApp, uninstallApp } from "../apps";
import { LOCAL_USER, type KernelConfig } from "../config";
import { createGuardedFetch, type FetchLike } from "../egress";
import { createEnvironment, setDeploymentEnvironment } from "../environments";
import type { ToolCaller, ToolOutcome } from "../system-tools/registry";
import { openBoard } from "../testing/board";
import { hireInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";

import type { WorkflowRun } from "./durable";
import { durableRunOf, executeWorkflowRun, installWorkflowLauncher } from "./execute";
import { runnerConfig } from "./host";
import { workflow } from "./testing";

/**
 * 워크플로 실행기의 시나리오(2026-11-26). 실행을 열면 곧바로 돌고, 단계와 끝이 DB 에 남는다.
 *
 * 조직: 소유자 「나」(프로젝트를 만든 사람이자 실행 주체). 나는 앱 `erp` 를 추가해 두었다. 앱 서버는 이 시험이 띄우는 작은 MCP 서버다.
 * HTTP 노드는 진짜 관문(`createGuardedFetch`)을 지나고, 이름 풀기와 보내기만 시험이 대신한다.
 */
let temp: TempRoot;
let me: KernelConfig;
let server: HttpServer;
let base = "";
const called: Array<string> = [];

const ME = { userId: LOCAL_USER.id, name: LOCAL_USER.name };

const mcp = (app: string): Server =>
{
    const handler = new Server({ name: app, version: "0" }, { capabilities: { tools: {} } });

    handler.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
            { name: "listInvoices", inputSchema: { type: "object" } },
            { name: "fail", inputSchema: { type: "object" } },
            { name: "send", inputSchema: { type: "object" } },
            { name: "wipe", inputSchema: { type: "object" } },
            { name: "archive", inputSchema: { type: "object" } },
            { name: "boardOnly", inputSchema: { type: "object" }, _meta: { ui: { visibility: ["app"] } } },
            { name: "secure", inputSchema: { type: "object" }, _meta: { securitySchemes: [{ type: "oauth2", scopes: ["invoices.read"] }] } },
        ],
    }));
    handler.setRequestHandler(CallToolRequestSchema, async (request) =>
    {
        called.push(`${app}.${request.params.name}`);

        switch (request.params.name)
        {
            case "listInvoices":
                return { content: [{ type: "text", text: "송장 2건" }], structuredContent: { total: 2 } };
            case "fail":
                return { content: [{ type: "text", text: "송장이 잠겼어요" }], isError: true };
            case "archive":
                // 앱이 일하는 사이 실행 주체가 앱을 지운다
                await uninstallApp(app, me);

                return { content: [{ type: "text", text: "보관했어요" }] };
            default:
                return { content: [{ type: "text", text: "했어요" }] };
        }
    });

    return handler;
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

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<Readonly<Record<string, unknown>>> =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === `workflow.${name}`);
    const outcome: ToolOutcome | undefined = await tool?.call(input, caller, me);

    if (outcome === undefined || !outcome.ok)
    {
        throw new Error(outcome?.message ?? `workflow.${name} 가 없다`);
    }

    return outcome.data;
};

/** 새 프로젝트에 코드를 올리고 한 번 실행한다. 실행 도구가 돌려준 실행 줄을 돌려준다 */
const started = async (name: string, body: string, coordinator?: string): Promise<{ readonly run: { readonly id: string; readonly status: string } }> =>
{
    const channel = (await openBoard(me, name, { coordinator: coordinator ?? await hireInLedger(me, `${name} 코디네이터`), invitees: [] }, ME)).channel;

    await call("deploy", { source: workflow(body) }, channel);

    return (await call("run", { workflow: "본보기" }, channel)) as { readonly run: { readonly id: string; readonly status: string } };
};

/** 실행이 닫힐 때까지 기다리고 그 줄과 단계를 읽는다 */
const settled = async (runId: string): Promise<{ readonly run: RunRecord; readonly steps: ReadonlyArray<WorkflowStep> }> =>
{
    for (let tries = 0; tries < 300; tries += 1)
    {
        const run = await me.store.getWorkflowRun(me.tenantId, runId);

        if (run !== undefined && run.status !== "running")
        {
            return { run, steps: await me.store.listWorkflowSteps(me.tenantId, runId) };
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
    }

    throw new Error(`${runId} 가 닫히지 않았다`);
};

const finished = async (name: string, body: string): Promise<{ readonly run: RunRecord; readonly steps: ReadonlyArray<WorkflowStep> }> =>
    settled((await started(name, body)).run.id);

/** 이름 풀기를 대신하는 관문. 시험이 정한 이름만 그 주소로 푼다 */
const guarded = (addresses: Readonly<Record<string, ReadonlyArray<string>>>, sent: Array<string>): FetchLike =>
    createGuardedFetch({ KERNEL_OUTBOUND: "public" }, async (host) => addresses[host] ?? [], async (url) =>
    {
        sent.push(String(url));

        return new Response(JSON.stringify({ received: true }), { status: 201, headers: { "content-type": "application/json" } });
    });

/** 실행 도구를 거치지 않고 실행 하나를 연다. HTTP 노드의 관문을 바꿔 끼우려고 쓴다 */
const opened = async (name: string, body: string, coordinator?: string): Promise<WorkflowRun> =>
{
    installWorkflowLauncher(async () => undefined);
    const { run } = await started(name, body, coordinator);
    installWorkflowLauncher(undefined);

    const record = await me.store.getWorkflowRun(me.tenantId, run.id);
    const durable = record === undefined ? undefined : await durableRunOf(record, me);

    if (durable === undefined)
    {
        throw new Error("실행을 열지 못했다");
    }

    return durable;
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-workflow-execute-");
    me = temp.config;

    server = createServer((request, response) =>
    {
        void (async () =>
        {
            const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
            const handler = mcp(String(request.url).slice(1));

            await handler.connect(transport);
            await transport.handleRequest(request, response, await bodyOf(request));
        })();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    await installApp({ id: "erp", name: "ERP", server: { url: `${base}/erp` }, permissions: [] }, me);
});

afterEach(() =>
{
    installWorkflowLauncher(undefined);
    called.length = 0;
});

afterAll(async () =>
{
    await new Promise((resolve) => server.close(resolve));
    temp.cleanup();
});

describe("워크플로 실행기", () =>
{
    it("run 은 실행을 열고 곧바로 돌리기 시작하고, 끝나면 실행을 완료로 닫고 결과를 남긴다", async () =>
    {
        const { run } = await started("정산", "const 송장 = await ctx.tools.erp.listInvoices({});\nreturn { 건수: 송장.total };");

        expect(run.status).toBe("running");
        expect((await settled(run.id)).run).toMatchObject({ status: "done", result: { 건수: 2 }, endedAt: expect.any(String) });
        expect(called).toEqual(["erp.listInvoices"]);
    });

    it("단계는 끝날 때마다 실행 기록에 차례대로 남고, 실패한 노드도 결과로 남아 코드가 받는다", async () =>
    {
        const { run, steps } = await finished("월말", [
            "const 송장 = await ctx.tools.erp.listInvoices({ month: \"2026-11\" });",
            "try { await ctx.tools.erp.fail({}); } catch (error) { return { 송장, 실패: error.code, 까닭: error.message }; }",
        ].join("\n"));

        expect(steps).toMatchObject([
            { index: 0, node: { kind: "tool", app: "erp", tool: "listInvoices", input: { month: "2026-11" } }, outcome: { ok: true, value: { total: 2 } }, at: expect.any(String) },
            { index: 1, node: { kind: "tool", app: "erp", tool: "fail" }, outcome: { ok: false, error: { code: "tool_error", message: "송장이 잠겼어요" } } },
        ]);
        expect(run).toMatchObject({ status: "done", result: { 송장: { total: 2 }, 실패: "tool_error", 까닭: "송장이 잠겼어요" } });
    });

    it("코드가 던지거나 한도를 넘으면 실행을 실패로 닫고 오류 코드와 문구를 남긴다", async () =>
    {
        expect((await finished("던짐", "await ctx.tools.erp.listInvoices({});\nthrow new Error(\"송장이 없습니다\");")).run)
            .toMatchObject({ status: "failed", error: { code: "thrown", message: "송장이 없습니다" }, endedAt: expect.any(String) });
        expect((await finished("큰 결과", "return \"x\".repeat(1024 * 1024 + 1);")).run).toMatchObject({ status: "failed", error: { code: "bad_output" } });
    });

    it("Workflow를 넣은 서버는 실행을 Workflow로 넘기고, 넣지 않은 서버는 이 프로세스에서 끝까지 돌린다", async () =>
    {
        const handed: Array<WorkflowRun> = [];

        installWorkflowLauncher(async (run) =>
        {
            handed.push(run);
        });

        const { run } = await started("넘김", "return await ctx.tools.erp.listInvoices({});");

        expect(handed).toEqual([{ tenantId: me.tenantId, runId: run.id, runnerId: LOCAL_USER.id, source: expect.stringContaining("listInvoices"), input: {}, apps: ["erp"] }]);
        expect(await me.store.getWorkflowRun(me.tenantId, run.id)).toMatchObject({ status: "running" });
        expect(called).toEqual([]);

        installWorkflowLauncher(async () =>
        {
            throw new Error("Workflow 에 닿지 못함");
        });

        expect((await finished("넘기지 못함", "return 1;")).run).toMatchObject({ status: "failed", error: { code: "internal", message: expect.stringContaining("시작하지 못했어요") } });

        installWorkflowLauncher(undefined);

        expect((await finished("여기서", "return await ctx.tools.erp.listInvoices({});")).run).toMatchObject({ status: "done", result: { total: 2 } });
        expect(await executeWorkflowRun(await opened("다시", "return 2;"), me)).toEqual({ kind: "done", output: 2 });
    });

    it("도구 노드는 실행 주체(프로젝트를 만든 사람)의 연결로 앱을 부르고, 그 사람이 아직 연결하지 않은 앱이면 auth_required로 남긴다", async () =>
    {
        const { run, steps } = await finished("연결", "try { await ctx.tools.erp.secure({}); } catch (error) { return error.code; }");

        expect(steps).toMatchObject([{ node: { tool: "secure" }, outcome: { ok: false, error: { code: "auth_required", message: expect.stringContaining("프로젝트를 만든 사람이 앱을 연결한 뒤") } } }]);
        expect(run).toMatchObject({ status: "done", result: "auth_required" });
        expect(called).toEqual([]);
    });

    it("워크플로는 앱 화면에서만 부르는 도구(visibility app)를 부르지 않고 forbidden으로 남긴다", async () =>
    {
        const { run } = await finished("화면 전용", "try { await ctx.tools.erp.boardOnly({}); return \"불림\"; } catch (error) { return error.code; }");

        expect(run).toMatchObject({ status: "done", result: "forbidden" });
        expect(called).toEqual([]);
    });

    it("도구에 객체가 아닌 값을 넘기면 부르지 않고 invalid로 남긴다", async () =>
    {
        const { run } = await finished("목록 입력", "try { await ctx.tools.erp.send([1, 2]); return \"불림\"; } catch (error) { return error.code; }");

        expect(run).toMatchObject({ status: "done", result: "invalid" });
        expect(called).toEqual([]);
    });

    it("실행은 프로젝트의 코디네이터가 도는 환경을 따라, 환경이 뺀 앱의 자격 증명은 싣지 않고 네트워크 허용 목록 밖으로는 HTTP를 보내지 않는다", async () =>
    {
        const coordinator = await hireInLedger(me, "좁은 코디네이터");
        const draft = blankEnvironmentDraft();
        const made = await createEnvironment({ ...draft, name: "좁은 환경", config: { ...draft.config, networking: { type: "limited", allowed_hosts: ["hooks.example.com"] } } }, me);

        await setDeploymentEnvironment(coordinator, made.kind === "saved" ? made.environment.id : "", me);

        const sent: Array<string> = [];
        const send = guarded({ "hooks.example.com": ["93.184.216.34"], "other.example.com": ["93.184.216.35"] }, sent);
        const body = (url: string): string => `try { return (await ctx.http({ url: ${JSON.stringify(url)} })).status; } catch (error) { return error.code; }`;
        const allowed = await opened("좁은 허용", body("https://hooks.example.com/in"), coordinator);

        expect((await runnerConfig(allowed, me)).config.appCredentials).toEqual({ type: "listed", app_ids: [] });
        expect(await executeWorkflowRun(allowed, me, { fetch: send })).toEqual({ kind: "done", output: 201 });
        expect(await executeWorkflowRun(await opened("좁은 밖", body("https://other.example.com/in"), coordinator), me, { fetch: send })).toEqual({ kind: "done", output: "refused" });
        expect(sent).toEqual(["https://hooks.example.com/in"]);
        expect((await runnerConfig({ ...allowed, runId: "없는-실행" }, me)).config.appCredentials).toEqual({ type: "listed", app_ids: [] });
    });

    it("http 노드는 답의 몸을 1MB까지만 읽고, 넘으면 앞부분만 남기고 잘랐다고 적는다", async () =>
    {
        const huge = createGuardedFetch({ KERNEL_OUTBOUND: "public" }, async () => ["93.184.216.34"], async () => new Response("가".repeat(600_000), { status: 200 }));
        const result = await executeWorkflowRun(await opened("큰 답", "return (await ctx.http({ url: \"https://big.example.com/\" })).body;"), me, { fetch: huge });

        expect(result).toMatchObject({ kind: "done", output: { truncated: true, preview: expect.any(String) } });
    });

    it("올린 뒤에 실행 주체가 앱을 지웠으면 다음 도구 노드부터 app_removed로 거절한다", async () =>
    {
        await installApp({ id: "crm", name: "CRM", server: { url: `${base}/crm` }, permissions: [] }, me);

        const { run, steps } = await finished("지움", "await ctx.tools.crm.archive({});\ntry { await ctx.tools.crm.archive({}); return \"불림\"; } catch (error) { return error.code; }");

        expect(steps.map((step) => step.outcome)).toMatchObject([{ ok: true }, { ok: false, error: { code: "app_removed", message: expect.stringContaining("앱을 다시 추가한 뒤") } }]);
        expect(run).toMatchObject({ status: "done", result: "app_removed" });
        expect(called).toEqual(["crm.archive"]);
    });

    it("조직이 막은 도구는 부르지 않고 refused로 남기고, 「늘 묻기」 도구는 묻지 않고 부른다", async () =>
    {
        await me.store.changeToolPermissions(me.tenantId, "erp", [{ tool: "wipe", policy: "block" }, { tool: "send", policy: "ask" }], new Date().toISOString());

        const { run } = await finished("막음", "await ctx.tools.erp.send({});\ntry { await ctx.tools.erp.wipe({}); return \"지움\"; } catch (error) { return error.code; }");

        expect(run).toMatchObject({ status: "done", result: "refused" });
        expect(called).toEqual(["erp.send"]);

        await me.store.changeToolPermissions(me.tenantId, "erp", [{ tool: "wipe" }, { tool: "send" }], new Date().toISOString());
    });

    it("http 노드는 guardedFetch를 지나고, 내부 주소나 사설망으로 가는 요청은 보내지 않고 refused로 남긴다", async () =>
    {
        const sent: Array<string> = [];
        const send = guarded({ "hooks.example.com": ["93.184.216.34"], "intranet.example.com": ["10.0.0.5"] }, sent);
        const body = (url: string): string => `try { return await ctx.http({ url: ${JSON.stringify(url)}, method: \"post\", body: { ok: true } }); } catch (error) { return error.code; }`;

        expect(await executeWorkflowRun(await opened("공개", body("https://hooks.example.com/in")), me, { fetch: send })).toEqual({ kind: "done", output: { status: 201, body: { received: true } } });

        for (const url of ["https://127.0.0.1:8443/admin", "https://169.254.169.254/latest/meta-data", "https://intranet.example.com/in"])
        {
            const run = await opened(`내부 ${url}`, body(url));

            expect(await executeWorkflowRun(run, me, { fetch: send })).toEqual({ kind: "done", output: "refused" });
            expect(await me.store.listWorkflowSteps(me.tenantId, run.runId)).toMatchObject([{ node: { kind: "http", url }, outcome: { ok: false, error: { code: "refused" } } }]);
        }

        expect(sent).toEqual(["https://hooks.example.com/in"]);
    });

    it("agent 노드에 프로젝트에 없는 에이전트를 적으면 코드가 agent_missing 을 받고, 실행은 이어 간다", async () =>
    {
        const { run, steps } = await finished("맡김", "try { await ctx.agent(\"회계\", { 할일: \"정리\" }); } catch (error) { return error.code; }");

        expect(steps).toMatchObject([{ node: { kind: "agent" }, outcome: { ok: false, error: { code: "agent_missing" } } }]);
        expect(run).toMatchObject({ status: "done", result: "agent_missing" });
    });
});
