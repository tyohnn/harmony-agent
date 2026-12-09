import type { Actor, SessionRecord } from "@os-playground/agents";

import type { KernelConfig } from "./config";

/**
 * 뿌리 메시지 층을 걷는 동안의 양쪽 쓰기(2026-12-09, PR-A). 작업과 끝남이 아직 뿌리 메시지에 있으므로(`task.thread_id` · `thread_closure`), 그 뿌리를 바꿀 때
 * 그 아래 세션에도 같은 것을 적는다(`session.task_id` · `session.closed_*`). 다음 PR 이 세션에서 읽기 시작하고, 마지막 PR 이 옛 칸과 이 파일을 걷는다.
 *
 * ⚠ 세션 쪽 쓰기는 뿌리 쪽 쓰기가 된 뒤에만 한다. 세션 쪽이 실패해도 뿌리 쪽은 되돌리지 않는다(옮기기 마이그레이션이 다시 채운다).
 */

/** 그 뿌리 아래 세션 모두(보관한 것도) */
const sessionsUnder = async (rootId: string, config: KernelConfig): Promise<ReadonlyArray<SessionRecord>> =>
{
    const [live, archived] = await Promise.all([
        config.store.listSessions(config.tenantId, { threadIds: [rootId] }),
        config.store.listSessions(config.tenantId, { threadIds: [rootId], archived: true }),
    ]);

    return [...live, ...archived];
};

/** 뿌리가 끝났으니 그 아래 세션도 같은 때 · 끝낸 이 · 결과로 끝낸다 */
export const closeRootSessions = async (rootId: string, closure: { readonly at: string; readonly by: Actor; readonly result: string }, config: KernelConfig): Promise<void> =>
{
    const sessions = await sessionsUnder(rootId, config);

    await Promise.all(sessions.map((session) => config.store.closeSession(config.tenantId, session.id, closure)));
};

/** 뿌리가 다시 열렸으니 그 아래 세션도 다시 연다 */
export const reopenRootSessions = async (rootId: string, config: KernelConfig): Promise<void> =>
{
    const sessions = await sessionsUnder(rootId, config);

    await Promise.all(sessions.filter((session) => session.closure !== undefined).map((session) => config.store.reopenSession(config.tenantId, session.id)));
};

/** 그 뿌리를 스레드로 가진 작업. 하나일 때만이다(둘 이상이면 옮기기 마이그레이션이 정한다) */
export const taskOfRoot = async (projectId: string, rootId: string, config: KernelConfig): Promise<string | undefined> =>
{
    const tasks = (await config.store.listTasks(config.tenantId, { projectId })).filter((task) => task.threadId === rootId);

    return tasks.length === 1 ? tasks[0]?.id : undefined;
};

/** 뿌리가 작업의 스레드가 되었으니 그 아래 세션도 그 작업을 가리킨다 */
export const tieRootSessions = async (rootId: string, taskId: string, config: KernelConfig): Promise<void> =>
{
    const sessions = await sessionsUnder(rootId, config);

    await Promise.all(sessions.filter((session) => session.taskId === undefined).map((session) => config.store.setSessionTask(config.tenantId, session.id, taskId)));
};

/**
 * 작업 스레드(뿌리) 아래 새로 연 세션이 그 작업을 가리키게 한다. 만들 때 함께 적지 않고 만든 뒤에 묶는다: 그 작업에 같은 에이전트의 다른 세션이 이미 있으면(작업이 새 뿌리로 옮겨 간 때)
 * 묶지 못하고(`taken`) 세션은 그대로 선다. 세션 열기가 이 쓰기 때문에 실패하지 않게 한다
 */
export const tieTaskSession = async (session: Pick<SessionRecord, "id" | "threadId" | "projectId">, config: KernelConfig): Promise<void> =>
{
    if (session.threadId === undefined || session.projectId === undefined)
    {
        return;
    }

    const taskId = await taskOfRoot(session.projectId, session.threadId, config);

    if (taskId !== undefined)
    {
        await config.store.setSessionTask(config.tenantId, session.id, taskId);
    }
};
