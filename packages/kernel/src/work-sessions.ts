import { channelAgents, type SessionRecord, type WorkSessionRef } from "@os-playground/agents";

import { channelInfo, type ChannelInfo } from "./channel-context";
import type { KernelConfig } from "./config";
import { sendMessage, startInstanceSession, type OutgoingMessage } from "./turns";

/**
 * 프로젝트의 일하는 세션을 뿌리 메시지 없이 연다(2026-12-09, PR-B2). 코디네이터의 `thread.open` · 작업 담당 · 가운데의 멘션 · 트리거 · 워크플로의 에이전트 노드가
 * 모두 이 길로 연다. 채널 본문에는 아무것도 남지 않고, 세션은 프로젝트(`projectId`) · 제목 · 작업(`taskId`)을 든다.
 *
 * ⚠ 받는 에이전트는 그 프로젝트의 에이전트(코디네이터 · 더한 에이전트)여야 한다. 아니면 열지 않는다.
 * ⚠ 작업의 세션은 (작업, 에이전트)마다 하나다(INV-AGENT-02). 이미 있으면 새로 열지 않고 그 세션을 돌려주며 말도 보내지 않는다(`opened: false`). 보낼지는 부르는 쪽이 정한다.
 * ⚠ 번호(`id`)를 정해 열면 같은 번호의 세션이 이미 있을 때 그 세션을 돌려준다(워크플로의 재시도).
 */
export interface WorkPlace
{
    /** 세션의 제목. 「세션」 탭의 줄에 선다 */
    readonly title: string;
    readonly taskId?: string;
    readonly id?: string;
}

export interface WorkSession
{
    readonly sessionId: string;
    /** 이번에 새로 열었다. 이미 있던 세션이면 거짓이고 말을 보내지 않았다 */
    readonly opened: boolean;
}

/** 프로젝트의 일하는 세션인가: 프로젝트에 서고 코디네이터의 채널 세션이 아니다 */
export const isWorkSession = (record: Pick<SessionRecord, "projectId" | "header">): boolean =>
    record.projectId !== undefined && record.header.channel === undefined;

/** 그 작업에서 그 에이전트가 일하는 세션 */
export const taskSessionOf = async (taskId: string, instanceId: string, config: KernelConfig): Promise<SessionRecord | undefined> =>
    (await config.store.listSessions(config.tenantId, { taskIds: [taskId], instanceId }))[0];

export const startWorkSession = async (projectId: string, instanceId: string, message: OutgoingMessage, place: WorkPlace, config: KernelConfig): Promise<WorkSession | undefined> =>
{
    const project = await config.store.getProject(config.tenantId, projectId);

    if (project === undefined || !channelAgents(project).includes(instanceId))
    {
        return undefined;
    }

    const existing = place.taskId !== undefined
        ? await taskSessionOf(place.taskId, instanceId, config)
        : place.id === undefined ? undefined : await config.store.getSession(config.tenantId, place.id);

    if (existing !== undefined)
    {
        return existing.projectId === projectId && existing.instanceId === instanceId ? { sessionId: existing.id, opened: false } : undefined;
    }

    const started = await startInstanceSession(instanceId, message, config, {
        projectId,
        work: true,
        title: place.title.trim(),
        ...(place.taskId === undefined ? {} : { taskId: place.taskId }),
        ...(place.id === undefined ? {} : { id: place.id }),
    });

    return started === undefined ? undefined : { sessionId: started.id, opened: true };
};

/** 그 프로젝트의 일하는 세션(작업 · 에이전트). 도메인의 `reportTarget` 이 부모를 담당한 이의 세션을 찾는다 */
export const workSessionRefs = async (projectId: string, config: KernelConfig): Promise<ReadonlyArray<WorkSessionRef>> =>
    (await config.store.listSessions(config.tenantId, { projectId })).filter(isWorkSession).map((session) => ({
        sessionId: session.id,
        ...(session.taskId === undefined ? {} : { taskId: session.taskId }),
        ...(session.instanceId === undefined ? {} : { instanceId: session.instanceId }),
    }));

/** 이미 있는 일하는 세션에 말을 잇는다. 그 세션을 찾지 못하면 `undefined` 다 */
export const callIntoSession = async (sessionId: string, message: OutgoingMessage, config: KernelConfig): Promise<string | undefined> =>
    (await sendMessage(sessionId, message, config)) === "missing" ? undefined : sessionId;

/** 일하는 세션과 그 프로젝트 채널. 일하는 세션이 아니거나 채널을 읽지 못하면 `undefined` 다 */
export interface WorkSessionPlace
{
    readonly record: SessionRecord;
    readonly info: ChannelInfo;
}

export const workSessionOf = async (sessionId: string, config: KernelConfig): Promise<WorkSessionPlace | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const info = record?.projectId === undefined || !isWorkSession(record) ? undefined : await channelInfo({ kind: "project", projectId: record.projectId }, config);

    return record === undefined || info === undefined ? undefined : { record, info };
};
