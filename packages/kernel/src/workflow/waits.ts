import { randomUUID } from "node:crypto";
import { setTimeout as sleepFor } from "node:timers/promises";

import { waitOpen, type WorkflowWait } from "@os-playground/agents";
import { LIMITS, type Json, type WorkflowNode } from "@os-playground/workflows";

import { kernelEnv, type KernelConfig, type KernelEnv } from "../config";
import { loggedAs } from "../failure";

import { workflowToken, type WorkflowRun } from "./durable";

/**
 * 워크플로 실행의 기다림(2026-11-26): 승인(`ctx.approve`) · 신호(`ctx.waitFor`) · 에이전트에게 맡긴 일(`ctx.agent`, 2026-11-27, 스레드를 여는 쪽은 `agent-node.ts`).
 *
 * - 노드가 기다리기 시작하면 DB 에 기다림을 연다(`openWorkflowWait`). 승인이면 처음 열 때 한 번, 프로젝트를 만든 사람의 받은편지함에 알린다.
 * - 답(`answerWorkflowApproval`)과 신호(`signalWorkflowRun`)는 먼저 DB 의 기다림을 닫고, 그다음 기다리던 노드를 깨운다.
 *   창이 Workflow SDK 를 넣었으면 훅으로 넘기고(`installWorkflowResumer`), 넣지 않았으면 이 프로세스에서 기다리던 노드를 부른다.
 * - 기한까지 답이 없으면 노드가 답 없이 닫는다(`expireWorkflowWait`). 승인은 늘 7일, 신호는 노드가 정한 시간(7일까지), 에이전트는 1시간(`LIMITS.agentMs`)이다.
 *
 * ⚠ **답의 정본은 DB 다.** 기다림은 한 번만 닫히므로 답과 기한이 겹쳐도 하나만 선다. 기한으로 닫으려다 이미 답이 닫았으면 그 답을 돌려준다.
 *    훅으로 넘기지 못해도 답은 DB 에 남아, 노드는 기한에 그 답을 받는다(늦게라도 잃지 않는다).
 * ⚠ 누가 답할 수 있는지는 여기서 보지 않는다. 시스템 도구(`system-tools/workflow-waits.ts`)가 먼저 판정한다.
 */
export type WaitingNode = Extract<WorkflowNode, { kind: "approve" | "wait" | "agent" }>;

/** 훅으로 답을 넘기는 길. 기다리는 훅이 없으면 `false` 다 */
export type WorkflowResumer = (token: string, payload: Json) => Promise<boolean>;

const holder = globalThis as typeof globalThis & {
    osPlaygroundWorkflowResumer?: WorkflowResumer;
    osPlaygroundWorkflowWaiters?: Map<string, (payload: Json) => void>;
};

/** 창이 뜰 때 Workflow 의 `resumeHook()` 을 넣는다 */
export const installWorkflowResumer = (resumer: WorkflowResumer | undefined): void =>
{
    holder.osPlaygroundWorkflowResumer = resumer;
};

const waiters = (): Map<string, (payload: Json) => void> =>
{
    holder.osPlaygroundWorkflowWaiters ??= new Map();

    return holder.osPlaygroundWorkflowWaiters;
};

/** 기다림의 훅 토큰. 승인이면 `approve`, 신호면 `signal:<이름>`, 에이전트면 `agent` 를 실어 한 종류의 자리에 다른 종류의 답을 넣지 못하게 한다 */
export const waitToken = (runId: string, wait: Pick<WorkflowWait, "index" | "kind" | "name">): string =>
    workflowToken(runId, wait.index, wait.kind === "signal" ? `signal:${wait.name}` : wait.kind);

const nodeWait = (index: number, node: WaitingNode): Pick<WorkflowWait, "index" | "kind" | "name"> =>
{
    switch (node.kind)
    {
        case "approve":
            return { index, kind: "approve", name: node.title };
        case "wait":
            return { index, kind: "signal", name: node.signal };
        case "agent":
            return { index, kind: "agent", name: node.agent };
    }
};

/** 노드가 기다리는 가장 긴 시간 */
const waitMsOf = (node: WaitingNode): number =>
    node.kind === "approve" ? LIMITS.waitMs : node.kind === "agent" ? LIMITS.agentMs : Math.min(node.timeoutMs, LIMITS.waitMs);

/** 밖에서 서명해 넣는 신호를 받는 자리의 표시. 신호 기다리기가 `external: true` 일 때만 기다림의 자세한 값에 적는다 */
const EXTERNAL = { external: true } as const;

/** 기다림에 적을 자세한 값. 승인의 자세한 글, 에이전트에게 넘긴 입력, 밖의 신호를 받는 자리의 표시이고, 없으면(`null`) 적지 않는다 */
const detailOf = (node: WaitingNode): Json | undefined =>
{
    switch (node.kind)
    {
        case "approve":
            return node.detail ?? undefined;
        case "agent":
            return node.input ?? undefined;
        default:
            return node.external === true ? EXTERNAL : undefined;
    }
};

/** 밖에서 서명해 넣는 신호를 받는 자리인가 */
const takesExternal = (wait: WorkflowWait): boolean =>
    typeof wait.detail === "object" && wait.detail !== null && !Array.isArray(wait.detail) && "external" in wait.detail && wait.detail.external === true;

const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/** 승인이 열렸다고 프로젝트를 만든 사람에게 알린다. 그 사람 하나에게만 선다 */
const noticeApproval = async (run: WorkflowRun, wait: WorkflowWait, env: KernelEnv, now: Date): Promise<void> =>
{
    const record = await env.store.getWorkflowRun(run.tenantId, run.runId);
    const workflow = record === undefined ? undefined : await env.store.getWorkflow(run.tenantId, record.workflowId);
    const project = workflow === undefined ? undefined : await env.store.getProject(run.tenantId, workflow.projectId);

    if (workflow === undefined || project === undefined)
    {
        return;
    }

    // ux-writing: 받은편지함의 알림. 답하는 길(프로젝트에서 에이전트에게 말한다)을 본문에 적는다
    await env.store.addNotification(run.tenantId, {
        id: randomUUID(),
        title: clip(`「${wait.name}」 승인 요청`, 80),
        body: "프로젝트에서 에이전트에게 승인하거나 거절한다고 말해 주세요. 7일 안에 답하지 않으면 거절로 처리해요.",
        source: { type: "workflow_approval", channel: { kind: "project", projectId: project.id }, runId: run.runId, index: wait.index, workflowName: workflow.name },
        recipient: project.createdBy,
        createdAt: now.toISOString(),
    });
};

/**
 * 열린 기다림에 할 일. 승인이면 처음 열렸을 때(`created`) 알리고, 에이전트면 스레드를 열어 일을 맡긴다(`agent-node.ts` 가 넣는다).
 * ⚠ 이미 있던 열린 줄에도 부른다(`created: false`). 줄을 연 뒤 할 일을 마치기 전에 멈춘 단계를 재시도가 이어 받게 하려는 것이다. 할 일은 다시 해도 같아야 한다
 */
export type WaitOpened = (run: WorkflowRun, wait: WorkflowWait, node: WaitingNode, env: KernelEnv, now: Date, created: boolean) => Promise<void>;

const noticeIfApproval: WaitOpened = async (run, wait, _node, env, now, created) =>
{
    if (created && wait.kind === "approve")
    {
        await noticeApproval(run, wait, env, now).catch(loggedAs(`워크플로의 승인을 알리지 못했어요(${run.runId})`, undefined));
    }
};

/**
 * 노드가 기다리기 시작할 때 기다림을 연다. 같은 자리가 이미 닫혔으면 그 줄을 돌려주고(다시 돌리기), 끝난 실행이면 `undefined` 다.
 * 줄이 열려 있으면(처음이든 다시든) `opened` 를 부르고, 그 뒤의 줄을 다시 읽어 돌려준다(여는 일이 곧바로 닫았을 수 있다).
 * ⚠ 알림이 실패해도 기다림은 그대로 연다. 서버 기록에 남긴다
 */
export const openWorkflowWait = async (run: WorkflowRun, index: number, node: WaitingNode, env: KernelEnv = kernelEnv(), now: Date = new Date(), opened: WaitOpened = noticeIfApproval): Promise<WorkflowWait | undefined> =>
{
    const detail = detailOf(node);
    const result = await env.store.openWorkflowWait(run.tenantId, run.runId, {
        ...nodeWait(index, node),
        ...(detail === undefined ? {} : { detail }),
        now: now.toISOString(),
        deadline: new Date(now.getTime() + waitMsOf(node)).toISOString(),
    });

    if (result === undefined || !waitOpen(result.wait))
    {
        return result?.wait;
    }

    await opened(run, result.wait, node, env, now, result.created);

    return (await env.store.listWorkflowWaits(run.tenantId, run.runId)).find((wait) => wait.index === index) ?? result.wait;
};

/** 기한이 지나 답 없이 닫는다. 그 사이 답이 먼저 닫았으면 그 답을 돌려준다 */
export const expireWorkflowWait = async (run: WorkflowRun, index: number, env: KernelEnv = kernelEnv(), now: Date = new Date()): Promise<Json | undefined> =>
{
    const closed = await env.store.closeWorkflowWait(run.tenantId, run.runId, index, { now: now.toISOString() });
    if (closed !== undefined)
    {
        return undefined;
    }

    return (await env.store.listWorkflowWaits(run.tenantId, run.runId)).find((wait) => wait.index === index)?.answer;
};

/** 기한을 재는 길. 시험이 시계를 바꾼다. 끊기면 곧바로 돌아온다 */
export type WaitTimer = (ms: number, signal: AbortSignal) => Promise<void>;

const realTimer: WaitTimer = async (ms, signal) =>
{
    await sleepFor(ms, undefined, { signal }).catch(() => undefined);
};

/**
 * 이 프로세스에서 기다림 하나를 기다린다(Workflow 를 넣지 않은 서버). 답이면 그 값, 기한이면 `undefined` 다.
 * ⚠ 깨울 자리를 DB 에 열기 전에 세운다. 열자마자 온 답도 놓치지 않는다
 */
export const awaitWorkflowWait = async (run: WorkflowRun, index: number, node: WaitingNode, env: KernelEnv = kernelEnv(), timer: WaitTimer = realTimer, opened: WaitOpened = noticeIfApproval): Promise<Json | undefined> =>
{
    const token = waitToken(run.runId, nodeWait(index, node));
    const stop = new AbortController();
    const answered = new Promise<Json>((resolve) => waiters().set(token, resolve));

    try
    {
        const wait = await openWorkflowWait(run, index, node, env, new Date(), opened);
        if (wait === undefined || !waitOpen(wait))
        {
            return wait?.answer;
        }

        const got = await Promise.race([answered, timer(Math.max(0, Date.parse(wait.deadline) - Date.now()), stop.signal).then(() => undefined)]);

        return got === undefined ? expireWorkflowWait(run, index, env) : got;
    }
    finally
    {
        stop.abort();
        waiters().delete(token);
    }
};

/** 닫은 기다림의 답을 기다리던 노드에 넘긴다. 훅이 아직 서지 않았을 수 있어 짧게 몇 번 다시 해 본다(합쳐 1초 안쪽, 도구의 답을 오래 붙들지 않는다) */
const deliver = async (token: string, payload: Json): Promise<void> =>
{
    const resumer = holder.osPlaygroundWorkflowResumer;
    if (resumer === undefined)
    {
        waiters().get(token)?.(payload);

        return;
    }

    for (let attempt = 0; attempt < 3; attempt += 1)
    {
        if (await resumer(token, payload).catch(loggedAs(`워크플로의 훅에 답을 넘기지 못했어요(${token})`, false)))
        {
            return;
        }

        await sleepFor(200 * 2 ** attempt);
    }

    // ⚠ 넘기지 못해도 답은 DB 에 있다. 노드는 기한에 그 답을 받는다
    console.error(`[kernel] 워크플로의 훅을 찾지 못해 기한에 답을 넘겨요(${token})`);
};

export type WaitAnswer =
    | { readonly kind: "ok"; readonly wait: WorkflowWait }
    | { readonly kind: "missing" }
    | { readonly kind: "ended" }
    | { readonly kind: "closed"; readonly wait: WorkflowWait }
    | { readonly kind: "ambiguous"; readonly waits: ReadonlyArray<WorkflowWait> };

/** 기다림 하나를 답으로 닫고 기다리던 노드를 깨운다 */
const close = async (runId: string, wait: WorkflowWait, answer: Json, answeredBy: string | undefined, config: KernelConfig, now: Date): Promise<WaitAnswer> =>
{
    const closed = await config.store.closeWorkflowWait(config.tenantId, runId, wait.index, { answer, ...(answeredBy === undefined ? {} : { answeredBy }), now: now.toISOString() });

    if (closed === undefined)
    {
        // 그 사이 다른 답이나 기한이 닫았거나 실행이 끝났다
        const run = await config.store.getWorkflowRun(config.tenantId, runId);

        return run?.status !== "running" ? { kind: "ended" } : { kind: "closed", wait };
    }

    await deliver(waitToken(runId, closed), answer);

    return { kind: "ok", wait: closed };
};

/**
 * 에이전트의 기다림을 그 결과로 닫고 기다리던 노드를 깨운다(`agent-node.ts`). 열린 에이전트 자리가 아니면 아무것도 하지 않는다.
 * ⚠ 결과는 사람의 답이 아니라 답한 사람을 적지 않는다
 */
export const settleAgentWait = async (runId: string, index: number, answer: Json, config: KernelConfig, now: Date = new Date()): Promise<WaitAnswer> =>
{
    const waits = await runWaits(runId, config);
    if ("kind" in waits)
    {
        return waits;
    }

    const target = waits.find((wait) => wait.index === index && wait.kind === "agent");
    if (target === undefined)
    {
        return { kind: "missing" };
    }

    return waitOpen(target) ? close(runId, target, answer, undefined, config, now) : { kind: "closed", wait: target };
};

/** 도는 실행의 기다림들. 없는 실행이면 `missing`, 끝난 실행이면 `ended` 다 */
const runWaits = async (runId: string, config: KernelConfig): Promise<ReadonlyArray<WorkflowWait> | { readonly kind: "missing" | "ended" }> =>
{
    const run = await config.store.getWorkflowRun(config.tenantId, runId);
    if (run === undefined)
    {
        return { kind: "missing" };
    }

    return run.status === "running" ? config.store.listWorkflowWaits(config.tenantId, runId) : { kind: "ended" };
};

/**
 * 승인에 답한다. `index` 를 비우면 그 실행에서 열린 승인 하나에 답하고, 둘 이상이면 고르라고 돌려준다(`ambiguous`).
 * 없는 자리 · 신호 자리는 `missing`, 이미 닫힌 자리는 `closed`, 끝난 실행은 `ended` 이고 어느 쪽도 실행을 바꾸지 않는다.
 */
export const answerWorkflowApproval = async (
    runId: string,
    answer: { readonly index?: number; readonly approved: boolean; readonly by: string },
    config: KernelConfig,
    now: Date = new Date(),
): Promise<WaitAnswer> =>
{
    const waits = await runWaits(runId, config);
    if ("kind" in waits)
    {
        return waits;
    }

    const approvals = waits.filter((wait) => wait.kind === "approve");
    const open = approvals.filter(waitOpen);
    const target = answer.index === undefined ? (open.length === 1 ? open[0] : undefined) : approvals.find((wait) => wait.index === answer.index);

    if (answer.index === undefined && open.length > 1)
    {
        return { kind: "ambiguous", waits: open };
    }

    if (target === undefined)
    {
        return { kind: "missing" };
    }

    return waitOpen(target) ? close(runId, target, { approved: answer.approved }, answer.by, config, now) : { kind: "closed", wait: target };
};

/**
 * 신호를 넣는다. 그 이름으로 기다리는 가장 앞의 자리에만 들어가고, 기다리는 자리가 없으면 `missing` 이다(승인 자리에는 넣지 않는다).
 * ⚠ 신호의 값은 코드가 받는 값이다. 사람의 답이 아니므로 답한 사람을 적지 않는다. 밖에서 서명해 넣은 신호(`delivery`)는 `external: true` 로 연 자리에만 들어가고,
 *    그 배달 번호(`webhook:<webhook-id>`)를 적어 같은 배달이 다시 와도 다음 자리에 들어가지 않게 한다(DB 가 한 실행에 한 자리로 묶는다, `hook-signals.ts`)
 */
export const signalWorkflowRun = async (runId: string, signal: string, payload: Json, config: KernelConfig, now: Date = new Date(), delivery?: string): Promise<WaitAnswer> =>
{
    const waits = await runWaits(runId, config);
    if ("kind" in waits)
    {
        return waits;
    }

    const target = waits
        .filter((wait) => wait.kind === "signal" && wait.name === signal && waitOpen(wait) && (delivery === undefined || takesExternal(wait)))
        .sort((a, b) => a.index - b.index)[0];

    return target === undefined ? { kind: "missing" } : close(runId, target, payload, delivery, config, now);
};
