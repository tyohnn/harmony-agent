import type { WorkflowRun as RunRecord } from "@os-playground/agents";
import type { Outcome, Step, WorkflowNode } from "@os-playground/workflows";

import { kernelEnv, type KernelConfig, type KernelEnv } from "../config";
import { loggedAs } from "../failure";

import type { WorkflowRun } from "./durable";
import { runWorkflow, type Journal, type RunResult } from "./engine";
import { workflowHost, type HostOptions } from "./host";

/**
 * 워크플로 실행 하나를 실제로 돌리는 길(2026-11-26). `workflow.run` 과 다음 PR 의 트리거가 실행 줄을 연 뒤 부른다(`projects.ts` 의 `startProjectWorkflow`).
 *
 * - 창이 Workflow SDK 를 넣었으면(`installWorkflowLauncher`) 실행을 Workflow 로 넘기고 곧바로 돌아온다. 단계마다 그 몸이 `recordWorkflowStep` 과
 *   `endWorkflowRun` 을 불러 DB 에 남긴다(`apps/shell/src/workflows/workflow-run.ts`).
 * - 넣지 않았으면 이 프로세스에서 끝까지 돌린다(`executeWorkflowRun`). 기록은 DB 의 단계 줄이고 끝도 DB 에 적는다. 로컬 개발의 길이다.
 *
 * ⚠ **Workflow 에 실어 보내는 값은 DB 의 줄에서 짓는다**(`durableRunOf`): 그 실행이 고정한 버전의 코드 · 앱, 실행 주체는 프로젝트를 만든 사람이다.
 * ⚠ 끝은 DB 가 한 번만 받는다(`finishWorkflowRun` 은 도는 줄만 고친다). 두 길이 겹쳐도 끝이 둘 서지 않는다.
 */
export type WorkflowLauncher = (run: WorkflowRun) => Promise<void>;

const holder = globalThis as typeof globalThis & { osPlaygroundWorkflowLauncher?: WorkflowLauncher };

/** 창이 뜰 때 Workflow 의 `start()` 를 넣는다. 시험은 실행을 붙들어 두는 것을 넣는다 */
export const installWorkflowLauncher = (launcher: WorkflowLauncher | undefined): void =>
{
    holder.osPlaygroundWorkflowLauncher = launcher;
};

/** Workflow 에 실어 보낼 실행. 없는 실행 · 버전 · 프로젝트면 `undefined` 다 */
export const durableRunOf = async (record: RunRecord, config: KernelConfig): Promise<WorkflowRun | undefined> =>
{
    const workflow = await config.store.getWorkflow(config.tenantId, record.workflowId);
    const version = await config.store.getWorkflowVersion(config.tenantId, record.workflowId, record.version);
    const project = workflow === undefined ? undefined : await config.store.getProject(config.tenantId, workflow.projectId);

    if (version === undefined || project === undefined)
    {
        return undefined;
    }

    return { tenantId: config.tenantId, runId: record.id, runnerId: project.createdBy, source: version.source, input: record.input, apps: version.apps };
};

/** 단계 하나를 DB 에 남긴다. 같은 자리가 이미 있거나 끝난 실행이면 남기지 않는다 */
export const recordWorkflowStep = async (run: WorkflowRun, index: number, step: Step, env: KernelEnv = kernelEnv(), now: Date = new Date()): Promise<void> =>
{
    await env.store.appendWorkflowStep(run.tenantId, run.runId, { index, node: step.node, outcome: step.outcome, at: now.toISOString() });
};

/** 실행의 끝. 코드가 낸 결과이거나, 코드에 닿기 전에 멈춘 실패(`internal`)다 */
export type RunEnding = RunResult | { readonly kind: "failed"; readonly error: { readonly code: "internal"; readonly message: string } };

/** 실행을 닫는다. 이미 닫혔으면 그대로 둔다 */
export const endWorkflowRun = async (run: WorkflowRun, result: RunEnding, env: KernelEnv = kernelEnv(), now: Date = new Date()): Promise<void> =>
{
    await env.store.finishWorkflowRun(run.tenantId, run.runId, result.kind === "done" ? { status: "done", result: result.output } : { status: "failed", error: result.error }, now.toISOString());
};

/** DB 의 단계 줄을 기록으로 쓴다 */
const storedJournal = (run: WorkflowRun, env: KernelEnv): Journal =>
{
    let next = 0;

    return {
        read: async () =>
        {
            const steps = await env.store.listWorkflowSteps(run.tenantId, run.runId);
            next = steps.length;

            return steps.map((step): Step => ({ node: step.node, outcome: step.outcome }));
        },
        append: async (step: { readonly node: WorkflowNode; readonly outcome: Outcome }) =>
        {
            await recordWorkflowStep(run, next, step, env);
            next += 1;
        },
    };
};

/** 이 프로세스에서 실행 하나를 끝까지 돌리고 DB 에 닫는다 */
export const executeWorkflowRun = async (run: WorkflowRun, env: KernelEnv = kernelEnv(), options: HostOptions = {}): Promise<RunEnding> =>
{
    const result = await runWorkflow({ source: run.source, input: run.input, apps: run.apps, journal: storedJournal(run, env), host: await workflowHost(run, env, options) })
        .catch((error: unknown): RunEnding => ({ kind: "failed", error: { code: "internal", message: `실행이 멈췄어요: ${error instanceof Error ? error.message : String(error)}` } }));

    await endWorkflowRun(run, result, env);

    return result;
};

/**
 * 연 실행을 돌리기 시작한다. Workflow 를 넣었으면 넘기고, 아니면 이 프로세스에서 기다리지 않고 돌린다.
 * ⚠ 돌리기의 실패는 실행을 실패로 닫고 서버 기록에 남긴다. 부른 쪽(도구 · 트리거)은 실행 번호를 곧바로 받는다.
 */
export const launchWorkflowRun = async (record: RunRecord, config: KernelConfig): Promise<void> =>
{
    const run = await durableRunOf(record, config);

    if (run === undefined)
    {
        await config.store.finishWorkflowRun(config.tenantId, record.id, { status: "failed", error: { code: "missing", message: "실행할 버전을 찾지 못했어요" } }, new Date().toISOString());

        return;
    }

    const launcher = holder.osPlaygroundWorkflowLauncher;

    if (launcher !== undefined)
    {
        // ⚠ 넘기지 못했으면 실행이 영영 도는 줄로 남지 않게 실패로 닫는다
        await launcher(run).catch(async (error: unknown) =>
        {
            loggedAs(`워크플로 실행을 넘기지 못했어요(${record.id})`, undefined)(error);
            await endWorkflowRun(run, { kind: "failed", error: { code: "internal", message: "실행을 시작하지 못했어요. 잠시 뒤 다시 실행해 주세요" } }, config);
        });

        return;
    }

    void executeWorkflowRun(run, config).catch(loggedAs(`워크플로 실행을 닫지 못했어요(${record.id})`, undefined));
};
