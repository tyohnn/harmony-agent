import { afterAll, beforeAll, describe, expect, it } from "vitest";

// ⚠ 시스템 도구 목록을 먼저 읽는다. 다른 커널 모듈을 먼저 읽으면 도구 묶음 사이의 고리가 덜 선 채 읽힌다
import { SYSTEM_TOOLS } from "./index";
import { COLLEAGUE_USER } from "../auth/seed";
import { installApp } from "../apps";
import { LOCAL_USER, type KernelConfig } from "../config";
import { openBoard } from "../testing/board";
import { hireInLedger, sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { installWorkflowLauncher } from "../workflow/execute";
import { workflow } from "../workflow/testing";
import type { ToolCaller, ToolOutcome } from "./registry";
import { VALUE_PREVIEW } from "./workflow";

/**
 * 워크플로 도구의 시나리오(2026-11-26). 워크플로는 프로젝트에 두고, 쓰는 도구는 프로젝트를 만든 사람이 시작한 턴이나 사람이 없는 턴에서만 한다.
 *
 * 조직: 소유자 「나」(프로젝트를 만든 사람이자 실행 주체)와 구성원 「동료」. 나는 앱 `erp` 를 추가해 두었다.
 */
let temp: TempRoot;
let me: KernelConfig;

const ME = { userId: LOCAL_USER.id, name: LOCAL_USER.name };
const COLLEAGUE = { userId: COLLEAGUE_USER.id, name: COLLEAGUE_USER.name };

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === `workflow.${name}`);
    if (tool === undefined)
    {
        throw new Error(`workflow.${name} 가 없다`);
    }

    return tool.call(input, caller, me);
};

const dataOf = (outcome: ToolOutcome): Readonly<Record<string, unknown>> =>
{
    if (!outcome.ok)
    {
        throw new Error(outcome.message);
    }

    return outcome.data;
};

const messageOf = (outcome: ToolOutcome): string => (outcome.ok ? "" : outcome.message);

/** 새 프로젝트와 그 코디네이터의 채널 세션. `by` 를 주면 그 사람이 말한 턴이고, 비우면 사람이 없는 턴이다 */
const board = async (name: string, by?: { readonly userId: string; readonly name: string }): Promise<ToolCaller> =>
    (await openBoard(me, name, { coordinator: await hireInLedger(me, `${name} 코디네이터`), invitees: [] }, by)).channel;

const SOURCE = workflow("return await ctx.tools.erp.listInvoices({});");

const runIdOf = (outcome: ToolOutcome): string => String((dataOf(outcome).run as { readonly id: string }).id);

beforeAll(async () =>
{
    // ⚠ 이 시험은 도구가 실행을 여는 데까지만 잰다. 실행은 붙들어 두어 도는 줄로 남긴다(돌리기는 `workflow/execute.test.ts`)
    installWorkflowLauncher(async () => undefined);
    temp = tempRoot("kernel-workflow-tools-");
    me = temp.config;
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    await installApp({ id: "erp", name: "ERP", server: { url: "https://erp.example.com/mcp" }, permissions: [] }, me);
});

afterAll(() =>
{
    installWorkflowLauncher(undefined);
    temp.cleanup();
});

describe("워크플로 도구", () =>
{
    it("deploy 는 검사를 지난 코드만 올리고, 실행 주체(프로젝트를 만든 사람)가 추가하지 않은 앱을 쓰면 그 앱을 알리며 올리지 않는다", async () =>
    {
        const channel = await board("정산", ME);

        expect(messageOf(await call("deploy", { source: workflow("const now = Date.now();") }, channel))).toMatch(/검사를 지나지 못했어요.*\n.*Date 는 쓸 수 없어요/);
        expect(messageOf(await call("deploy", { source: workflow("await ctx.tools.erp.close({});\nawait ctx.tools.slack.post({});") }, channel))).toContain("추가하지 않은 앱을 써서 올리지 못했어요: slack");
        expect(dataOf(await call("list", {}, channel))).toEqual({ workflows: [] });
        expect(dataOf(await call("deploy", { source: SOURCE }, channel))).toMatchObject({
            workflow: { name: "본보기", version: 1, enabled: true },
            triggers: [{ kind: "schedule", cron: "0 9 1 * *", timeZone: "Asia/Seoul" }],
            apps: ["erp"],
        });
        expect(dataOf(await call("deploy", { source: `${SOURCE}// 고침\n` }, channel))).toMatchObject({ workflow: { name: "본보기", version: 2 } });
        expect(dataOf(await call("get", { workflow: "본보기" }, channel))).toMatchObject({ source: `${SOURCE}// 고침\n`, apps: ["erp"] });
    });

    it("deploy·run·pause·resume 은 프로젝트를 만든 사람이 시작한 턴이나 사람이 없는 턴에서만, 다른 조직원이 시작한 턴이면 보기만 할 수 있다고 거절한다", async () =>
    {
        const unattended = await board("야간");

        expect(dataOf(await call("deploy", { source: SOURCE }, unattended))).toMatchObject({ workflow: { version: 1 } });
        expect(dataOf(await call("run", { workflow: "본보기" }, unattended))).toMatchObject({ run: { status: "running" } });

        const colleague = await board("공유", COLLEAGUE);
        const refused = "이 프로젝트를 만든 사람이 시작한 턴에서만 할 수 있어요";

        for (const [name, input] of [["deploy", { source: SOURCE }], ["run", { workflow: "본보기" }], ["pause", { workflow: "본보기" }], ["resume", { workflow: "본보기" }]] as const)
        {
            expect(messageOf(await call(name, input, colleague))).toContain(refused);
        }

        expect(dataOf(await call("list", {}, colleague))).toEqual({ workflows: [] });
    });

    it("워크플로가 맡긴 턴(ctx.agent)에서는 deploy·run·pause·resume 을 거절하고 읽기만 한다", async () =>
    {
        const channel = await board("되먹임");
        expect(dataOf(await call("deploy", { source: SOURCE }, channel))).toMatchObject({ workflow: { version: 1 } });
        await me.store.appendEvent(channel.sessionId, { kind: "event", at: 1, event: { kind: "user.said", text: "맡긴 일", workflow: { runId: "run", index: 0 } } }, new Date().toISOString());

        for (const [name, input] of [["deploy", { source: SOURCE }], ["run", { workflow: "본보기" }], ["pause", { workflow: "본보기" }], ["resume", { workflow: "본보기" }]] as const)
        {
            expect(messageOf(await call(name, input, channel))).toContain("워크플로가 맡긴 일 안에서는 워크플로를 올리거나 실행할 수 없어요");
        }

        expect(dataOf(await call("list", {}, channel))).toMatchObject({ workflows: [{ name: "본보기" }] });
    });

    it("모든 도구는 세션이 선 프로젝트의 워크플로만 다루고, 프로젝트 밖의 세션이면 거절한다", async () =>
    {
        const mine = await board("하나", ME);
        const other = await board("둘", ME);
        const outside: ToolCaller = { sessionId: await sessionInLedger(me, mine.instanceId, LOCAL_USER.id), instanceId: mine.instanceId };
        const deployed = dataOf(await call("deploy", { source: SOURCE }, mine)).workflow as { readonly id: string };

        for (const ref of ["본보기", deployed.id])
        {
            expect(messageOf(await call("get", { workflow: ref }, other))).toContain("그 워크플로를 찾지 못했어요");
            expect(messageOf(await call("run", { workflow: ref }, other))).toContain("그 워크플로를 찾지 못했어요");
            expect(messageOf(await call("pause", { workflow: ref }, other))).toContain("그 워크플로를 찾지 못했어요");
            expect(messageOf(await call("runs", { workflow: ref }, other))).toContain("그 워크플로를 찾지 못했어요");
        }

        expect(dataOf(await call("list", {}, other))).toEqual({ workflows: [] });

        for (const [name, input] of [["deploy", { source: SOURCE }], ["list", {}], ["get", { workflow: "본보기" }], ["run", { workflow: "본보기" }], ["runs", { workflow: "본보기" }], ["pause", { workflow: "본보기" }], ["resume", { workflow: "본보기" }]] as const)
        {
            expect(messageOf(await call(name, input, outside))).toContain("프로젝트 안의 세션에서만 쓸 수 있어요");
        }
    });

    it("run 은 켜진 워크플로를 지금 버전으로 한 번 시작해 실행 번호를 돌려주고, 꺼진 워크플로는 거절한다", async () =>
    {
        const channel = await board("견적", ME);

        await call("deploy", { source: SOURCE }, channel);
        await call("deploy", { source: `${SOURCE}// 둘째\n` }, channel);

        const started = dataOf(await call("run", { workflow: "본보기", input: { month: "2026-11" } }, channel));

        expect(started).toMatchObject({ run: { id: expect.any(String), workflow: "본보기", version: 2, status: "running" } });
        expect(messageOf(await call("run", { workflow: "본보기", input: { at: Number.NaN } }, channel))).toContain("JSON");

        await call("pause", { workflow: "본보기" }, channel);

        expect(messageOf(await call("run", { workflow: "본보기" }, channel))).toContain("꺼진 워크플로라 시작하지 않았어요");
        expect(dataOf(await call("resume", { workflow: "본보기" }, channel))).toMatchObject({ workflow: { enabled: true } });
        expect(dataOf(await call("run", { workflow: "본보기" }, channel))).toMatchObject({ run: { status: "running" } });
    });

    it("pause 는 새 실행만 막고 이미 도는 실행은 그대로 둔다", async () =>
    {
        const channel = await board("주간", ME);

        await call("deploy", { source: SOURCE }, channel);

        const runId = runIdOf(await call("run", { workflow: "본보기" }, channel));

        expect(dataOf(await call("pause", { workflow: "본보기" }, channel))).toMatchObject({ workflow: { enabled: false } });
        expect(dataOf(await call("list", {}, channel))).toMatchObject({ workflows: [{ name: "본보기", enabled: false, lastRun: { id: runId, status: "running" } }] });
        expect(await me.store.getWorkflowRun(me.tenantId, runId)).toMatchObject({ status: "running" });
        expect(dataOf(await call("list", { enabled: true }, channel))).toEqual({ workflows: [] });
    });

    it("runs 는 실행마다 상태와 단계별 노드·결과·시각을 돌려주고, 큰 값은 줄여서 싣는다", async () =>
    {
        const channel = await board("월말", ME);

        await call("deploy", { source: SOURCE }, channel);

        const first = runIdOf(await call("run", { workflow: "본보기" }, channel));
        const big = "가".repeat(VALUE_PREVIEW * 2);

        await me.store.appendWorkflowStep(me.tenantId, first, { index: 0, node: { kind: "tool", app: "erp", tool: "listInvoices", input: {} }, outcome: { ok: true, value: big }, at: "2026-11-26T01:00:00.000Z" });
        await me.store.finishWorkflowRun(me.tenantId, first, { status: "done", result: { total: 1 } }, "2026-11-26T01:01:00.000Z");
        // 같은 밀리초에 연 두 실행은 번호로 차례를 정해 어느 쪽이 앞일지 모른다. 시계가 넘어간 뒤에 둘째를 연다
        await new Promise((resolve) => setTimeout(resolve, 5));

        const second = runIdOf(await call("run", { workflow: "본보기" }, channel));
        const read = dataOf(await call("runs", { workflow: "본보기" }, channel)).runs as ReadonlyArray<{ readonly id: string; readonly status: string; readonly steps: ReadonlyArray<{ readonly outcome: { readonly value: string } }> }>;

        expect(read.map((run) => [run.id, run.status])).toEqual([[second, "running"], [first, "done"]]);
        expect(read[1]).toMatchObject({ result: { total: 1 }, endedAt: "2026-11-26T01:01:00.000Z", steps: [{ index: 0, node: { kind: "tool", app: "erp", tool: "listInvoices" }, at: "2026-11-26T01:00:00.000Z" }] });
        expect(read[1]?.steps[0]?.outcome.value).toContain(`(전체 ${JSON.stringify(big).length}자)`);
        expect(read[1]?.steps[0]?.outcome.value.length).toBeLessThan(VALUE_PREVIEW + 50);
        expect(dataOf(await call("runs", { workflow: "본보기", run: first }, channel))).toMatchObject({ runs: [{ id: first }] });
        expect(dataOf(await call("runs", { workflow: "본보기", limit: 1 }, channel))).toMatchObject({ runs: [{ id: second }] });
        expect(messageOf(await call("runs", { workflow: "본보기", run: "없는-실행" }, channel))).toContain("그 실행을 찾지 못했어요");
    });
});
