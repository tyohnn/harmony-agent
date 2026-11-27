import { createHash } from "node:crypto";

import { systemPrincipal, waitOpen, type WorkflowWait } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";
import { agentAnswer, agentOutcome, clipAnswer, LIMITS, type Json, type Outcome, type WorkflowNode } from "@os-playground/workflows";

import { channelInfo } from "../channel-context";
import { callIntoThread } from "../channels";
import { kernelFor, kernelEnv, type KernelConfig, type KernelEnv } from "../config";
import { loggedAs } from "../failure";
import { instanceWithDefinition } from "../instance-definition";

import type { WorkflowRun } from "./durable";
import { awaitWorkflowWait, openWorkflowWait, settleAgentWait, type WaitOpened, type WaitTimer } from "./waits";

/**
 * 워크플로의 에이전트 노드(2026-11-27, `ctx.agent(이름, 입력)`). 프로젝트의 에이전트에게 스레드를 하나 열어 일을 맡기고, 그 턴이 끝날 때의 답을 코드에 넘긴다.
 *
 * - 노드가 열리면 기다림(`agent`)을 DB 에 열고, 그 에이전트의 이름으로 프로젝트 채널에 뿌리 글을 남긴 뒤 그 아래 스레드 세션을 연다.
 *   맡긴 말에는 실행과 자리(`workflow`)를 적고 보낸 이는 싣지 않는다. 말한 사람이 없는 말이라 사람이 없는 턴이다(`unattendedTurn`).
 * - 그 말로 시작한 턴이 끝나면(`settleAgentTurn`, `turns.ts` 가 부른다) 마지막 답을 `{ text, thread }` 로, 실패하거나 멈췄으면 `agent_failed` 로 기다림을 닫는다.
 *   닫는 길은 승인 · 신호와 같아 훅이나 이 프로세스의 노드를 깨운다. 1시간(`LIMITS.agentMs`) 안에 닫히지 않으면 코드는 `timeout` 을 받는다.
 *
 * ⚠ **맡길 수 있는 이는 그 프로젝트의 구성원 에이전트뿐이다.** 이름은 프로젝트 채널의 명단과 견주고, 코디네이터 · 보관한 고용한 에이전트 · 정의는 맡기지 않는다.
 *   코디네이터의 자기 스레드는 사람이 시작한 턴에서 채널마다 몇 개로만 연다(`threadOpenPlan`). 워크플로가 그 문을 비켜 가지 않게 한다.
 * ⚠ **스레드는 자리마다 하나다.** 뿌리 글의 번호를 실행과 자리에서 정해(`agentThreadId`) 다시 돌리기 · durable 단계의 재시도가 같은 글을 찾는다.
 *   그 아래 세션이 이미 있으면 다시 맡기지 않고, 글만 서고 세션을 열지 못한 채 멈췄으면 재시도가 이어 연다.
 * ⚠ **맡긴 입력은 말에 넣지 않고 `workflow-input.json` 으로 붙인다.** `ctx.http` 의 응답처럼 밖에서 온 값이 사람 없는 턴의 지시문이 되지 않게 한다(트리거의 `webhook.json` 과 같다).
 * ⚠ 한 실행에서 동시에 맡겨 둘 수 있는 일은 `LIMITS.agentsAtOnce` 개다. 자리 번호가 앞선 열린 일만 세어, 한꺼번에 열린 자리들이 서로를 막지 않는다.
 *   거의 같은 때 열리면 앞 자리의 줄이 아직 없어 몇 개 더 지나갈 수 있다. 상한은 실물 턴이 크게 불어나지 않게 하는 정도의 경계다.
 * ⚠ 결과로 넘기는 것은 맡긴 말로 시작한 턴 하나다. 사람이 그 스레드에 이어 말한 턴은 기다림에 넣지 않는다.
 */
type AgentNode = Extract<WorkflowNode, { kind: "agent" }>;

const failure = (code: string, message: string): Outcome => ({ ok: false, error: { code, message } });

export { agentOutcome };

/**
 * 그 자리의 뿌리 글 번호. 조직 · 실행 · 자리에서 정해 다시 해도 같은 글을 가리킨다. 표의 열이 uuid 라 그 모양(버전 8)으로 짓는다
 */
export const agentThreadId = (run: WorkflowRun, index: number): string =>
{
    const hex = createHash("sha256").update(`workflow-agent\u0000${run.tenantId}\u0000${run.runId}\u0000${index}`).digest("hex");
    const variant = ((Number.parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);

    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

/** 실행이 놓인 프로젝트와 워크플로의 이름 */
const placeOf = async (run: WorkflowRun, config: KernelConfig): Promise<{ readonly projectId: string; readonly workflowName: string } | undefined> =>
{
    const record = await config.store.getWorkflowRun(run.tenantId, run.runId);
    const workflow = record === undefined ? undefined : await config.store.getWorkflow(run.tenantId, record.workflowId);

    return workflow === undefined ? undefined : { projectId: workflow.projectId, workflowName: workflow.name };
};

const INPUT_FILE = "workflow-input.json";

/** 에이전트에게 맡길 말. 입력은 붙인 파일에 있고, 마지막 답이 워크플로로 돌아간다고 함께 적는다 */
// ux-writing: 에이전트가 읽고 사람도 스레드에서 보는 맡긴 말
const briefOf = (workflowName: string): string =>
    `「${workflowName}」 워크플로가 맡긴 일이에요. 붙인 ${INPUT_FILE} 의 입력대로 일하고, 마지막 답에 결과를 적어 주세요. 그 답이 워크플로로 돌아가요.`;

/** 맡긴 입력을 붙일 파일 */
const inputUpload = (input: Json) => ({ name: INPUT_FILE, mediaType: "application/json", data: Buffer.from(JSON.stringify(input, null, 2), "utf8").toString("base64") });

/** 자리 번호가 앞선 열린 맡긴 일이 상한에 닿았는가 */
const tooManyAgents = async (run: WorkflowRun, index: number, config: KernelConfig): Promise<boolean> =>
    (await config.store.listWorkflowWaits(run.tenantId, run.runId)).filter((wait) => wait.kind === "agent" && wait.index < index && waitOpen(wait)).length >= LIMITS.agentsAtOnce;

/** 열린 자리의 에이전트에게 스레드를 열어 일을 맡긴다. 이미 맡겼으면 아무것도 하지 않는다. 맡기지 못하면 코드가 받을 실패를 돌려준다 */
const startAgentThread = async (run: WorkflowRun, index: number, node: AgentNode, env: KernelEnv, now: Date): Promise<Outcome | undefined> =>
{
    const config = kernelFor(run.tenantId, systemPrincipal("workflow"), env);
    const place = await placeOf(run, config);
    const info = place === undefined ? undefined : await channelInfo({ kind: "project", projectId: place.projectId }, config);
    const members = info?.roster.filter((each) => each.instanceId !== info.coordinator?.instanceId) ?? [];
    const member = members.find((each) => each.name === node.agent);

    // ux-writing: 워크플로 코드와 실행 기록이 받는 오류
    if (place === undefined || member === undefined)
    {
        const names = members.map((each) => `「${each.name}」`).join(", ");

        return failure("agent_missing", `이 프로젝트에 「${node.agent}」 에이전트가 없어요.${names === "" ? "" : ` 맡길 수 있는 에이전트는 ${names}예요.`}`);
    }

    const found = await instanceWithDefinition(member.instanceId, config);
    if (found === undefined)
    {
        return failure("inactive", `「${node.agent}」 에이전트에게 지금은 일을 맡길 수 없어요. 다른 에이전트에게 맡기거나 잠시 뒤 다시 실행해 주세요.`);
    }

    if (found.instance.status === "archived" || found.definition.archived)
    {
        return failure("inactive", `「${node.agent}」 에이전트는 보관돼 있어요. 다른 에이전트에게 맡겨 주세요.`);
    }

    const threadId = agentThreadId(run, index);
    const existing = await config.store.getChannelMessage(config.tenantId, threadId);

    if (existing !== undefined && (await config.store.listSessions(config.tenantId, { threadIds: [threadId], instanceId: member.instanceId })).length > 0)
    {
        return undefined;
    }

    if (existing === undefined && (await tooManyAgents(run, index, config)))
    {
        return failure("busy", `한 실행에서 동시에 맡길 수 있는 일은 ${LIMITS.agentsAtOnce}개까지예요. ctx.each의 concurrency를 ${LIMITS.agentsAtOnce} 이하로 줄여 주세요.`);
    }

    const root = existing ?? await config.store.addChannelMessage(config.tenantId, {
        id: threadId,
        channel: { kind: "project", projectId: place.projectId },
        author: { type: "instance", instanceId: member.instanceId },
        // ux-writing: 프로젝트 채널에 서는 스레드의 제목
        text: `「${place.workflowName}」 워크플로가 맡긴 일`,
        at: now.toISOString(),
    });
    const replied = root === undefined
        ? undefined
        : await callIntoThread(root.id, member.instanceId, { text: briefOf(place.workflowName), uploads: [inputUpload(node.input)], workflow: { runId: run.runId, index } }, config)
            .catch(loggedAs(`워크플로가 맡긴 스레드를 열지 못했어요(${run.runId})`, undefined));

    return replied?.kind === "started" || replied?.kind === "continued" ? undefined : failure("agent_failed", `「${node.agent}」 에이전트에게 일을 맡기지 못했어요. 잠시 뒤 다시 실행해 주세요.`);
};

/** 열린 에이전트의 기다림에 스레드를 연다(처음이든, 열다 멈춘 자리의 재시도든). 맡기지 못했으면 그 실패로 곧바로 닫는다 */
const startOnOpen: WaitOpened = async (run, wait, node, env, now) =>
{
    if (node.kind !== "agent")
    {
        return;
    }

    const refused = await startAgentThread(run, wait.index, node, env, now);
    if (refused !== undefined)
    {
        await env.store.closeWorkflowWait(run.tenantId, run.runId, wait.index, { answer: agentAnswer(refused), now: now.toISOString() });
    }
};

/** 에이전트 노드의 기다림을 연다(durable 단계). 열린 자리면 스레드를 열고(이미 열었으면 그대로), 끝난 실행이면 `undefined` 다 */
export const openAgentWait = async (run: WorkflowRun, index: number, node: AgentNode, env: KernelEnv = kernelEnv(), now: Date = new Date()): Promise<WorkflowWait | undefined> =>
    openWorkflowWait(run, index, node, env, now, startOnOpen);

/** 이 프로세스에서 에이전트 노드 하나를 맡기고 결과를 기다린다(Workflow 를 넣지 않은 서버) */
export const awaitAgentNode = async (run: WorkflowRun, index: number, node: AgentNode, env: KernelEnv = kernelEnv(), timer?: WaitTimer): Promise<Outcome> =>
    agentOutcome(await awaitWorkflowWait(run, index, node, env, timer, startOnOpen));

/** 턴의 마지막 답. 끝나지 않았거나 실패했으면 `agent_failed` 이고, 그 까닭은 서버 기록에만 남긴다(코드와 실행 기록에는 개발의 말을 싣지 않는다) */
const turnOutcome = (events: ReadonlyArray<SessionEvent>, threadId: string | undefined, origin: { readonly runId: string; readonly index: number }): Outcome =>
{
    const finished = [...events].reverse().find((event) => event.kind === "session.finished");
    const failed = [...events].reverse().find((event) => event.kind === "session.failed");

    if (finished?.kind === "session.finished" && !finished.isError)
    {
        return { ok: true, value: { text: clipAnswer(finished.result ?? "", LIMITS.callBytes), ...(threadId === undefined ? {} : { thread: threadId }) } };
    }

    const why = failed?.kind === "session.failed" ? failed.message : finished === undefined ? "턴이 멈췄다" : "턴이 오류로 끝났다";
    console.error(`[kernel] 워크플로가 맡긴 턴이 끝나지 못했어요(${origin.runId}:${origin.index}): ${why}`);

    // ux-writing: 워크플로 코드와 실행 기록이 받는 오류
    return failure("agent_failed", "에이전트가 일을 끝내지 못했어요. 그 스레드에서 무엇이 막혔는지 확인해 주세요.");
};

/**
 * 턴이 끝났을 때 부른다(`turns.ts`). 그 턴이 워크플로가 맡긴 말로 시작했으면 결과를 그 자리에 넘긴다. 아니면 아무것도 하지 않는다.
 * ⚠ 실행 번호는 그 세션의 조직(`config`)에서만 찾는다. 다른 조직의 실행에는 넣지 못한다
 */
export const settleAgentTurn = async (sessionId: string, events: ReadonlyArray<SessionEvent>, config: KernelConfig): Promise<void> =>
{
    const said = events.find((event) => event.kind === "user.said");
    if (said?.kind !== "user.said" || said.workflow === undefined)
    {
        return;
    }

    const record = await config.store.getSession(config.tenantId, sessionId);

    await settleAgentWait(said.workflow.runId, said.workflow.index, agentAnswer(turnOutcome(events, record?.threadId, said.workflow)), config);
};
