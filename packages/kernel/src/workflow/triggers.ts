import { randomUUID } from "node:crypto";

import { canSeeChannel, isProjectMaker, runKey, workflowDueAt, workflowTriggerInput, type Workflow, type WorkflowRun, type WorkflowRunStarter } from "@os-playground/agents";
import { LIMITS, type Json } from "@os-playground/workflows";

import { rosterOf } from "../access";
import { personOf, type KernelConfig } from "../config";
import { publicUrl } from "../grants";
import { newHookSecret, verifyHook, type HookHeaders } from "../hooks";

import { launchWorkflowRun } from "./execute";
import { projectWorkflow } from "./projects";

/**
 * 워크플로의 일정 · 웹훅 트리거(2026-11-27). 코드의 `schedule()` · `webhook()` 이 사람 없이 실행을 연다.
 *
 * - 시계(`tickProjectWorkflows`)는 켜진 워크플로의 지금 버전의 일정만 짚는다. 짚을 시각은 도메인의 `workflowDueAt` 이 정한다.
 * - 웹훅(`receiveWorkflowHook`)은 그 워크플로의 비밀로 Standard Webhooks 서명을 확인하고, 본문을 입력의 `body` 로 실행을 연다.
 * - 같은 시각 · 같은 `webhook-id` 는 실행의 트리거 번호(`runKey`)로 DB 가 한 번만 연다. 시계가 둘이어도, 보낸 쪽이 다시 보내도 실행은 하나다.
 *
 * ⚠ **`webhook()` 이 없는 워크플로 · 비밀이 없는 워크플로 · 틀린 서명 · 없는 워크플로는 모두 같은 거절이다.** 어느 것인지 밝히지 않는다.
 * ⚠ 꺼진 워크플로는 서명을 확인한 뒤에만 `disabled` 로 답한다. 서명 없이 켜짐을 엿보지 못한다.
 * ⚠ 한 워크플로에서 도는 실행이 `LIMITS.concurrentRuns` 개면 새 실행을 열지 않는다(`busy`). 사람 없이 들어오는 길이 실행을 불리지 못하게 하고, 동시에 와도 DB 가 한 쓰기 안에서 센다.
 */
const GRACE_MS = 90_000;

export type TriggeredStart =
    | { readonly kind: "ran"; readonly run: WorkflowRun }
    | { readonly kind: "duplicate" }
    | { readonly kind: "disabled" }
    | { readonly kind: "busy" };

export type WorkflowHookResult = TriggeredStart | { readonly kind: "rejected" };

/** 트리거가 실행을 하나 연다. 같은 번호 · 도는 실행의 수 · 켜짐은 DB 가 한 쓰기 안에서 가른다 */
const startTriggered = async (workflow: Workflow, startedBy: WorkflowRunStarter, input: Json, triggerKey: string, config: KernelConfig, now: Date): Promise<TriggeredStart> =>
{
    const started = await config.store.startTriggeredWorkflowRun(config.tenantId, {
        id: randomUUID(),
        workflowId: workflow.id,
        startedBy,
        input,
        triggerKey,
        maxRunning: LIMITS.concurrentRuns,
        now: now.toISOString(),
    });

    switch (started.kind)
    {
        case "ok":
            await launchWorkflowRun(started.run, config);

            return { kind: "ran", run: started.run };
        case "missing":
            return { kind: "disabled" };
        default:
            return started;
    }
};

/** 시계 한 번. 이 조직의 켜진 워크플로 가운데 지금 짚을 일정이 있는 것마다 실행을 연다. 이번에 연 실행을 돌려준다 */
export const tickProjectWorkflows = async (config: KernelConfig, now: Date = new Date(), graceMs: number = GRACE_MS): Promise<ReadonlyArray<WorkflowRun>> =>
{
    const opened: Array<WorkflowRun> = [];

    for (const scheduled of await config.store.listScheduledWorkflows(config.tenantId))
    {
        const due = workflowDueAt(scheduled, now, graceMs);
        const started = due === undefined
            ? undefined
            : await startTriggered(scheduled.workflow, "schedule", workflowTriggerInput({ scheduledAt: due }), runKey({ scheduledAt: due }), config, now);

        if (started?.kind === "ran")
        {
            opened.push(started.run);
        }
    }

    return opened;
};

/** 지금 버전에 `webhook()` 이 있는 워크플로. 없으면 `undefined` 다 */
export const hookedWorkflowOf = async (workflowId: string, config: KernelConfig): Promise<Workflow | undefined> =>
{
    const workflow = await config.store.getWorkflow(config.tenantId, workflowId);
    const version = workflow === undefined ? undefined : await config.store.getWorkflowVersion(config.tenantId, workflow.id, workflow.version);

    return version?.triggers.some((trigger) => trigger.kind === "webhook") === true ? workflow : undefined;
};

/** 들어온 웹훅. 서명은 받은 바이트 그대로 잰다 */
export const receiveWorkflowHook = async (workflowId: string, request: { readonly headers: HookHeaders; readonly body: string }, config: KernelConfig, now: Date = new Date()): Promise<WorkflowHookResult> =>
{
    const workflow = await hookedWorkflowOf(workflowId, config);
    const secret = workflow === undefined ? undefined : await config.store.getWorkflowHookSecret(config.tenantId, workflow.id);

    if (workflow === undefined || secret === undefined || verifyHook(secret, request.headers, request.body, now) !== "ok")
    {
        return { kind: "rejected" };
    }

    if (!workflow.enabled)
    {
        return { kind: "disabled" };
    }

    return startTriggered(workflow, "webhook", workflowTriggerInput({ body: request.body }), runKey({ webhookId: request.headers.id ?? "" }), config, now);
};

/** 웹훅의 주소. 창의 라우트 `POST /api/workflows/[id]/hooks` 와 같아야 한다 */
export const workflowHookUrl = (workflowId: string, env: NodeJS.ProcessEnv = process.env): string =>
    `${publicUrl(env)}/api/workflows/${encodeURIComponent(workflowId)}/hooks`;

/** 사람에게 비밀을 줄 때의 답 */
export type HookSecretOutcome = { readonly secret: string } | "missing" | "no_hook" | "view-only";

/**
 * 웹훅의 비밀을 사람에게 준다. 없으면 만들고(겹쳐 불러도 하나), `rotate` 면 새로 만들어 옛 비밀을 버린다.
 *
 * ⚠ **비밀은 프로젝트를 만든 사람이 창의 창구에서만 꺼낸다**(보안 점검 2026-11-27). 시스템 도구로 돌려주면 세션 기록과 채널의 답글에 남아
 *    그 채널을 보는 조직원이 모두 읽고, 그 워크플로를 만든 사람의 연결로 실행할 수 있게 된다. 도구(`workflow.webhook`)는 주소만 준다.
 * ⚠ 볼 수 없는 프로젝트 · 다른 프로젝트의 워크플로는 없는 것(`missing`)이고, 지금 버전에 `webhook()` 이 없으면 `no_hook` 이다.
 */
export const projectWorkflowHookSecret = async (projectId: string, workflowId: string, options: { readonly rotate: boolean }, config: KernelConfig, now: Date = new Date()): Promise<HookSecretOutcome> =>
{
    const person = personOf(config);
    const project = await config.store.getProject(config.tenantId, projectId);
    const workflow = project === undefined ? undefined : await projectWorkflow(projectId, workflowId, config);

    if (person === undefined || project === undefined || workflow === undefined || !canSeeChannel(config.principal, { kind: "project", projectId }, await rosterOf(config)))
    {
        return "missing";
    }

    if (!isProjectMaker(project, person.userId))
    {
        return "view-only";
    }

    if (await hookedWorkflowOf(workflow.id, config) === undefined)
    {
        return "no_hook";
    }

    const fresh = newHookSecret();

    if (options.rotate)
    {
        return (await config.store.setWorkflowHookSecret(config.tenantId, workflow.id, fresh, now.toISOString())) ? { secret: fresh } : "missing";
    }

    const secret = await config.store.ensureWorkflowHookSecret(config.tenantId, workflow.id, fresh, now.toISOString());

    return secret === undefined ? "missing" : { secret };
};

/** 웹훅 비밀이 이미 있는가. 도구가 비밀 없이 상태만 알린다 */
export const hasWorkflowHookSecret = async (workflowId: string, config: KernelConfig): Promise<boolean> =>
    (await config.store.getWorkflowHookSecret(config.tenantId, workflowId)) !== undefined;
