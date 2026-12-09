import { inTenant, ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";
import type { NewSession, SessionRecord } from "./store-sessions";

/**
 * 메모리 DB 의 세션이 드는 작업과 끝남(2026-12-09, 뿌리 메시지 층을 걷는 첫걸음). Postgres 의 `os.session` 의 `task_id` · `closed_*` 칸과 같은 일을 한다.
 *
 * ⚠ 작업은 같은 조직 · 같은 프로젝트의 것이어야 하고(외래 키 `(task_id, tenant_id, project_id)`), 한 작업에 같은 에이전트의 세션은 하나다(부분 유일 색인, INV-AGENT-02).
 *    Postgres 는 세션을 만들 때 둘을 어기면 거절하므로 메모리도 거절한다.
 */
export type SessionWorkLedger = Pick<Store, "closeSession" | "reopenSession" | "setSessionTask">;

/** 그 작업이 그 세션의 조직 · 프로젝트의 것인가 */
const taskFits = (state: LedgerState, session: Pick<SessionRecord, "tenantId" | "projectId">, taskId: string): boolean =>
{
    const task = ofTenant(state.tasks, session.tenantId, taskId);

    return task !== undefined && session.projectId !== undefined && task.projectId === session.projectId;
};

/** 그 작업에 같은 에이전트의 다른 세션이 있는가 */
const twinOf = (state: LedgerState, session: Pick<SessionRecord, "id" | "tenantId" | "instanceId">, taskId: string): boolean =>
    session.instanceId !== undefined
    && Object.values(state.sessions).some((other) => other.id !== session.id && other.tenantId === session.tenantId && other.taskId === taskId && other.instanceId === session.instanceId);

/** 세션을 만들기 전에 작업의 칸을 잰다. Postgres 의 외래 키 · 유일 색인에 걸리는 세션이면 그 오류를 돌려준다(만드는 쪽이 거절한다) */
export const newSessionTaskIssue = (state: LedgerState, session: NewSession): Error | undefined =>
{
    if (session.taskId === undefined)
    {
        return undefined;
    }

    if (!taskFits(state, session, session.taskId))
    {
        return new Error("세션은 같은 프로젝트의 작업만 가리켜요");
    }

    return twinOf(state, session, session.taskId) ? new Error("그 작업에는 이 에이전트의 세션이 이미 있어요") : undefined;
};

/** 지운 작업을 가리키던 세션은 남고 작업만 빈다(`on delete set null`) */
export const forgetDeletedTasks = (state: LedgerState, taskIds: ReadonlySet<string>): void =>
{
    state.sessions = Object.fromEntries(Object.entries(state.sessions).map(([key, session]) =>
    {
        if (session.taskId === undefined || !taskIds.has(session.taskId))
        {
            return [key, session];
        }

        const { taskId: _gone, ...rest } = session;

        return [key, rest];
    }));
};

export const memorySessionWork = (state: LedgerState, save: () => void): SessionWorkLedger =>
{
    const sessionOf = (tenantId: string, id: string): SessionRecord | undefined => ofTenant(state.sessions, tenantId, id);

    return {
        closeSession: async (tenantId, id, closure) =>
        {
            const found = sessionOf(tenantId, id);

            if (found === undefined || !inTenant(state, tenantId, closure.by))
            {
                return undefined;
            }

            const next: SessionRecord = { ...found, closure: structuredClone(closure) };

            state.sessions[id] = next;
            save();

            return structuredClone(next);
        },
        reopenSession: async (tenantId, id) =>
        {
            const found = sessionOf(tenantId, id);

            if (found?.closure === undefined)
            {
                return false;
            }

            const { closure: _closed, ...rest } = found;

            state.sessions[id] = rest;
            save();

            return true;
        },
        setSessionTask: async (tenantId, id, taskId) =>
        {
            const found = sessionOf(tenantId, id);

            if (found === undefined || !taskFits(state, found, taskId))
            {
                return "missing";
            }

            if (found.taskId !== undefined || twinOf(state, found, taskId))
            {
                return "taken";
            }

            state.sessions[id] = { ...found, taskId };
            save();

            return "set";
        },
    };
};
