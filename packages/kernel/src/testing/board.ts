import { randomUUID } from "node:crypto";

import type { ChannelScope } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import type { KernelConfig } from "../config";
import { live } from "../registry";
import { RELAY_TOOLS } from "../system-tools/relay";
import type { ToolCaller, ToolOutcome } from "../system-tools/registry";
import { TASK_TOOLS } from "../system-tools/task";
import { THREAD_TOOLS } from "../system-tools/thread";
import { ledProjectInLedger } from "./fixtures";

/**
 * 프로젝트 보드의 시나리오 시험이 함께 쓰는 받침(`task-board.test.ts` · `task-watch.test.ts`). 작업 · 말 전하기 · 스레드 도구를 세션의 자격으로 부르고,
 * 코디네이터(하모니 자리)의 채널 세션과 사람이 멘션해 연 스레드 세션을 DB 에 바로 세운다.
 */
const TOOLS = [...TASK_TOOLS, ...RELAY_TOOLS, ...THREAD_TOOLS];

/** 시스템 도구 하나를 그 세션의 자격으로 부른다 */
export const callTool = async (config: KernelConfig, name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> =>
{
    const found = TOOLS.find((candidate) => candidate.name === name);

    if (found === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return found.call(input, caller, config);
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null;

/** 도구가 돌려준 작업. 실패면 던진다 */
export const taskOf = (outcome: ToolOutcome): { readonly id: string; readonly thread?: string } =>
{
    const task = outcome.ok ? outcome.data.task : undefined;

    if (!outcome.ok || !isRecord(task) || typeof task.id !== "string")
    {
        throw new Error(`작업을 돌려주지 않았다: ${outcome.ok ? JSON.stringify(outcome.data) : outcome.message}`);
    }

    return { id: task.id, ...(typeof outcome.data.thread === "string" ? { thread: outcome.data.thread } : typeof task.thread === "string" ? { thread: task.thread } : {}) };
};

/** 그 세션에 선 사람의 메시지(실행된 말). 메모리에 없으면 DB 에서 읽는다 */
export const saidIn = async (config: KernelConfig, sessionId: string): Promise<ReadonlyArray<Extract<SessionEvent, { kind: "user.said" }>>> =>
{
    const running = live().get(sessionId)?.events.map((timed) => timed.event);
    const events = running ?? (await config.store.readEvents(sessionId)).map((entry) => entry.event);

    return events.filter((event): event is Extract<SessionEvent, { kind: "user.said" }> => event.kind === "user.said");
};

/** 그 세션의 이벤트. 메모리에 없으면 DB 에서 읽는다 */
export const eventsIn = async (config: KernelConfig, sessionId: string): Promise<ReadonlyArray<SessionEvent>> =>
    live().get(sessionId)?.events.map((timed) => timed.event) ?? (await config.store.readEvents(sessionId)).map((entry) => entry.event);

export const threadSessionsOf = async (config: KernelConfig, threadId: string): Promise<ReadonlyArray<{ readonly id: string; readonly instanceId?: string }>> =>
    config.store.listSessions(config.tenantId, { threadIds: [threadId] });

export interface Board
{
    readonly scope: ChannelScope;
    /** 코디네이터(하모니 자리)의 채널 세션 */
    readonly channel: ToolCaller;
}

/** 새 프로젝트와 그 코디네이터의 채널 세션. 장면마다 따로 세워 서로의 작업 · 세션이 섞이지 않게 한다. `by` 를 주면 채널 세션의 턴이 그 사람이 말한 턴이다 */
export const openBoard = async (config: KernelConfig, name: string, staffing: { readonly coordinator: string; readonly invitees: ReadonlyArray<string> }, by?: { readonly userId: string; readonly name: string }): Promise<Board> =>
{
    const projectId = await ledProjectInLedger(config, name, staffing);
    const scope: ChannelScope = { kind: "project", projectId };
    const sessionId = randomUUID();
    const at = new Date().toISOString();

    await config.store.createSession({ id: sessionId, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "보드를 짜 줘", model: "m", recordedAt: at, sdkVersion: "0", channel: { key: `project:${projectId}` } }, createdAt: at, instanceId: staffing.coordinator });
    await config.store.appendEvent(sessionId, { kind: "event", at: 0, event: { kind: "user.said", text: "보드를 짜 줘", ...(by === undefined ? {} : { by }) } }, at);

    return { scope, channel: { sessionId, instanceId: staffing.coordinator } };
};

/** 그 에이전트가 그 프로젝트에서 사람이 멘션해 연 스레드 세션. 작업 도구를 부르는 자리다. `by` 를 주면 그 사람이 말한 턴이다 */
export const mentionedIn = async (config: KernelConfig, scope: ChannelScope, instanceId: string, by?: { readonly userId: string; readonly name: string }): Promise<ToolCaller & { readonly messageId: string }> =>
{
    const messageId = randomUUID();
    const sessionId = randomUUID();
    const at = new Date().toISOString();
    const userId = (await config.store.listMembers(config.tenantId))[0]?.userId ?? "";

    await config.store.addChannelMessage(config.tenantId, { id: messageId, channel: scope, author: { type: "user", userId }, text: "보드를 봐 줘", at });
    await config.store.createSession({ id: sessionId, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "보드를 봐 줘", model: "m", recordedAt: at, sdkVersion: "0" }, createdAt: at, threadId: messageId, instanceId, ...(scope.kind === "project" ? { projectId: scope.projectId } : {}) });
    await config.store.appendEvent(sessionId, { kind: "event", at: 0, event: { kind: "user.said", text: "보드를 봐 줘", ...(by === undefined ? {} : { by }) } }, at);

    return { sessionId, instanceId, messageId };
};
