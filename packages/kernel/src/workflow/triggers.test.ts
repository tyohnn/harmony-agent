import { LIMITS } from "@os-playground/workflows";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// ⚠ 시스템 도구 목록을 먼저 읽는다. 다른 커널 모듈을 먼저 읽으면 도구 묶음 사이의 고리가 덜 선 채 읽힌다
import "../system-tools/index";
import { LOCAL_USER, type KernelConfig } from "../config";
import { newHookSecret, signHook } from "../hooks";
import { openBoard } from "../testing/board";
import { hireInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";

import { installWorkflowLauncher } from "./execute";
import { deployProjectWorkflow, switchProjectWorkflow } from "./projects";
import { projectWorkflowHookSecret, receiveWorkflowHook, tickProjectWorkflows } from "./triggers";

/**
 * 워크플로의 일정 · 웹훅 트리거의 시나리오(2026-11-27). 시계와 웹훅이 사람 없이 실행을 연다.
 *
 * 조직: 소유자 「나」(프로젝트를 만든 사람). 서울 9시는 UTC 0시다.
 * ⚠ 이 시험은 실행을 여는 데까지만 잰다. 실행은 붙들어 두어 도는 줄로 남긴다(돌리기는 `execute.test.ts`).
 */
let temp: TempRoot;
let me: KernelConfig;

const ME = { userId: LOCAL_USER.id, name: LOCAL_USER.name };

const DEPLOYED = new Date("2026-11-26T12:00:00.000Z");
const NINE = new Date("2026-11-27T00:00:30.000Z");

const source = (name: string, triggers: string): string => `import { defineWorkflow, schedule, webhook } from "@harmony/workflow";

export default defineWorkflow({
    name: "${name}",
    triggers: [${triggers}],
    async run(ctx)
    {
        return ctx.input;
    },
});
`;

const DAILY = "schedule(\"0 9 * * *\", \"Asia/Seoul\")";

/** 새 프로젝트와 그 코디네이터의 채널 세션 */
const board = async (name: string, by?: { readonly userId: string; readonly name: string }) =>
    openBoard(me, name, { coordinator: await hireInLedger(me, `${name} 코디네이터`), invitees: [] }, by);

const deploy = async (projectId: string, name: string, triggers: string, now: Date = DEPLOYED): Promise<string> =>
{
    const outcome = await deployProjectWorkflow(projectId, source(name, triggers), ME.userId, me, now);
    if (outcome.kind !== "ok")
    {
        throw new Error(`올리지 못했다: ${JSON.stringify(outcome)}`);
    }

    return outcome.workflow.id;
};

const signed = (secret: string, id: string, body: string, now: Date) =>
{
    const timestamp = String(Math.floor(now.getTime() / 1000));

    return { headers: { id, timestamp, signature: signHook(secret, id, timestamp, body) }, body };
};

/** 시험이 서명할 비밀. 사람에게 주는 길(`projectWorkflowHookSecret`)의 문은 `system-tools/workflow-hooks.test.ts` 가 잰다 */
const secretOf = async (workflowId: string): Promise<string> => (await me.store.ensureWorkflowHookSecret(me.tenantId, workflowId, newHookSecret(), DEPLOYED.toISOString())) ?? "";

beforeAll(async () =>
{
    installWorkflowLauncher(async () => undefined);
    temp = tempRoot("kernel-workflow-triggers-");
    me = temp.config;
});

afterAll(() =>
{
    installWorkflowLauncher(undefined);
    temp.cleanup();
});

describe("워크플로의 일정", () =>
{
    it("켜진 워크플로의 지금 버전에 schedule 이 있으면 시계가 그 시각에 실행을 schedule 로 열고, 같은 시각에 시계가 두 번 와도 한 번만 연다", async () =>
    {
        const { scope } = await board("아침");
        const flow = await deploy(scope.projectId, "아침 알림", DAILY);

        const first = await tickProjectWorkflows(me, NINE);
        const again = await tickProjectWorkflows(me, new Date("2026-11-27T00:01:00.000Z"));

        expect(first.filter((run) => run.workflowId === flow)).toMatchObject([
            { startedBy: "schedule", input: { trigger: "schedule", scheduledAt: "2026-11-27T00:00:00.000Z" }, triggerKey: "schedule/2026-11-27T00:00:00.000Z", status: "running" },
        ]);
        expect(again.filter((run) => run.workflowId === flow)).toEqual([]);
        expect(await me.store.listWorkflowRuns(me.tenantId, flow, 10)).toHaveLength(1);
    });

    it("꺼진 워크플로와 지난 버전의 일정은 실행하지 않는다", async () =>
    {
        const { scope } = await board("저녁");
        const off = await deploy(scope.projectId, "꺼 둔 알림", DAILY);
        const dropped = await deploy(scope.projectId, "일정을 뺀 알림", DAILY);

        await switchProjectWorkflow(scope.projectId, off, false, me, DEPLOYED);
        await deploy(scope.projectId, "일정을 뺀 알림", "webhook()");

        const opened = await tickProjectWorkflows(me, NINE);

        expect(opened.map((run) => run.workflowId)).not.toContain(off);
        expect(opened.map((run) => run.workflowId)).not.toContain(dropped);
    });

    it("올릴 때 읽지 못하는 cron 과 없는 시간대의 일정은 고칠 곳을 알리고 올리지 않는다", async () =>
    {
        const { scope } = await board("틀린 일정");

        expect(await deployProjectWorkflow(scope.projectId, source("틀린 시각", "schedule(\"0 25 * * *\", \"UTC\")"), ME.userId, me)).toMatchObject({
            kind: "invalid",
            issues: [{ code: "bad_schedule", message: expect.stringContaining("cron \"0 25 * * *\" 이 범위를 벗어났어요") }],
        });
        expect(await deployProjectWorkflow(scope.projectId, source("틀린 시간대", "schedule(\"0 9 * * *\", \"Mars/Olympus\")"), ME.userId, me)).toMatchObject({
            kind: "invalid",
            issues: [{ code: "bad_schedule", message: expect.stringContaining("시간대 \"Mars/Olympus\" 을 찾지 못했어요") }],
        });
        expect(await me.store.listWorkflows(me.tenantId, scope.projectId)).toEqual([]);
    });
});

describe("워크플로의 웹훅", () =>
{
    it("웹훅은 그 워크플로의 비밀로 서명을 확인하고 본문을 입력의 body 로 실행을 연다", async () =>
    {
        const { scope } = await board("주문");
        const flow = await deploy(scope.projectId, "주문 받기", "webhook()");
        const now = new Date();

        const result = await receiveWorkflowHook(flow, signed(await secretOf(flow), "msg_1", "{\"order\":7}", now), me, now);

        expect(result).toMatchObject({ kind: "ran", run: { workflowId: flow, startedBy: "webhook", input: { trigger: "webhook", body: { order: 7 } }, triggerKey: "webhook/msg_1" } });
    });

    it("webhook() 이 없는 워크플로, 비밀이 없는 워크플로, 틀린 서명, 없는 워크플로는 모두 같은 거절이다", async () =>
    {
        const { scope } = await board("거절");
        const scheduleOnly = await deploy(scope.projectId, "일정만", DAILY);
        const fresh = await deploy(scope.projectId, "비밀 없음", "webhook()");
        const hooked = await deploy(scope.projectId, "비밀 있음", "webhook()");
        const secret = await secretOf(hooked);
        const now = new Date();

        const own = await projectWorkflowHookSecret(scope.projectId, scheduleOnly, { rotate: false }, me);

        expect(own).toEqual({ secret: expect.stringMatching(/^whsec_/) });
        expect(await receiveWorkflowHook(scheduleOnly, signed(typeof own === "string" ? "" : own.secret, "msg_1", "{}", now), me, now)).toEqual({ kind: "rejected" });
        expect(await receiveWorkflowHook(fresh, signed(secret, "msg_1", "{}", now), me, now)).toEqual({ kind: "rejected" });
        expect(await receiveWorkflowHook(hooked, signed("whsec_dGxsbA==", "msg_1", "{}", now), me, now)).toEqual({ kind: "rejected" });
        expect(await receiveWorkflowHook(hooked, { ...signed(secret, "msg_1", "{}", now), body: "{\"bad\":1}" }, me, now)).toEqual({ kind: "rejected" });
        expect(await receiveWorkflowHook(crypto.randomUUID(), signed(secret, "msg_1", "{}", now), me, now)).toEqual({ kind: "rejected" });
        expect(await me.store.listWorkflowRuns(me.tenantId, hooked, 10)).toEqual([]);
    });

    it("같은 webhook-id 로 다시 오면 새 실행을 열지 않고 duplicate 로 답하고, 꺼진 워크플로는 서명을 확인한 뒤에만 disabled 로 답한다", async () =>
    {
        const { scope } = await board("다시 보냄");
        const flow = await deploy(scope.projectId, "다시 받기", "webhook()");
        const secret = await secretOf(flow);
        const now = new Date();

        expect((await receiveWorkflowHook(flow, signed(secret, "msg_1", "{}", now), me, now)).kind).toBe("ran");
        expect(await receiveWorkflowHook(flow, signed(secret, "msg_1", "{}", now), me, now)).toEqual({ kind: "duplicate" });

        await switchProjectWorkflow(scope.projectId, flow, false, me);

        expect(await receiveWorkflowHook(flow, signed(secret, "msg_2", "{}", now), me, now)).toEqual({ kind: "disabled" });
        expect(await receiveWorkflowHook(flow, signed("whsec_dGxsbA==", "msg_2", "{}", now), me, now)).toEqual({ kind: "rejected" });
        expect(await me.store.listWorkflowRuns(me.tenantId, flow, 10)).toHaveLength(1);
    });

    it(`한 워크플로에서 도는 실행이 ${LIMITS.concurrentRuns}개면 일정과 웹훅이 새 실행을 열지 않고 busy 다`, async () =>
    {
        const { scope } = await board("붐빔");
        const flow = await deploy(scope.projectId, "붐비는 일", `${DAILY}, webhook()`);
        const secret = await secretOf(flow);
        const now = new Date();

        for (let i = 0; i < LIMITS.concurrentRuns; i += 1)
        {
            await me.store.startWorkflowRun(me.tenantId, { id: crypto.randomUUID(), workflowId: flow, startedBy: "manual", input: {}, now: DEPLOYED.toISOString() });
        }

        expect(await receiveWorkflowHook(flow, signed(secret, "msg_1", "{}", now), me, now)).toEqual({ kind: "busy" });
        expect((await tickProjectWorkflows(me, NINE)).map((run) => run.workflowId)).not.toContain(flow);
        expect(await me.store.listWorkflowRuns(me.tenantId, flow, 20)).toHaveLength(LIMITS.concurrentRuns);
    });
});
