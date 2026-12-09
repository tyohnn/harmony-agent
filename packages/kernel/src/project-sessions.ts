import type { Actor, SessionClosure, Task } from "@os-playground/agents";

import { listSessions, sessionSummary, type SessionSummary } from "./catalog";
import { completeThread } from "./channel-wake";
import { personOf, type KernelConfig } from "./config";
import { controlsSession } from "./project-control";

/**
 * 프로젝트의 일하는 세션(2026-12-09, 뿌리 메시지 층 걷기 PR-B1). 화면의 「세션」 탭 · 작업의 패널이 뿌리 메시지 대신 이 줄에서 읽는다.
 *
 * ⚠ 코디네이터의 채널 세션은 가운데에 서므로 넣지 않는다. 보관한 세션도 넣지 않는다.
 * ⚠ 끝남 · 작업은 세션의 칸에서 읽는다(뿌리 메시지의 `thread_closure` · `task.thread_id` 는 더 읽지 않는다).
 */
export interface ProjectSessionLine
{
    readonly sessionId: string;
    readonly instanceId?: string;
    /** 맡은 에이전트의 이름 */
    readonly agent: string;
    readonly title: string;
    readonly status: SessionSummary["status"];
    /** 마지막 말 */
    readonly summary: string;
    readonly said: number;
    readonly startedAt: string;
    readonly updatedAt: string;
    /** 뿌리 메시지 아래 선 세션이면 그 뿌리. 답하기가 아직 이 번호로 간다(PR-B2 가 걷는다) */
    readonly threadId?: string;
    /** 끝난 세션이면 끝낸 때 · 끝낸 이의 종류와 이름 · 결과. 끝낸 이가 조직을 떠났으면 종류와 이름이 없다 */
    readonly closed?: { readonly at: string; readonly type?: Actor["type"]; readonly by?: string; readonly result: string };
    /** 작업의 세션이면 그 작업 */
    readonly task?: { readonly id: string; readonly status: Task["status"]; readonly root: boolean };
}

const PERSON = "사람";
const UNSTAFFED = "코디네이터";

const closedOf = (closure: SessionClosure, names: ReadonlyMap<string, string>): NonNullable<ProjectSessionLine["closed"]> =>
    closure.by === undefined
        ? { at: closure.at, result: closure.result }
        : { at: closure.at, type: closure.by.type, by: names.get(closure.by.type === "user" ? closure.by.userId : closure.by.instanceId) ?? PERSON, result: closure.result };

/** 프로젝트의 일하는 세션의 줄. 이름은 채널의 문맥(`names`)에서, 작업은 그 프로젝트의 작업에서 읽는다 */
export const projectSessionLines = async (projectId: string, names: ReadonlyMap<string, string>, tasks: ReadonlyArray<Task>, config: KernelConfig): Promise<ReadonlyArray<ProjectSessionLine>> =>
{
    const byId = new Map(tasks.map((task) => [task.id, task] as const));
    const sessions = (await listSessions(config, { projectId })).filter((session) => session.channel === undefined);

    return sessions.map((session) =>
    {
        const task = session.taskId === undefined ? undefined : byId.get(session.taskId);

        return {
            sessionId: session.id,
            ...(session.instanceId === undefined ? {} : { instanceId: session.instanceId }),
            agent: session.instanceId === undefined ? UNSTAFFED : (names.get(session.instanceId) ?? UNSTAFFED),
            title: session.title,
            status: session.status,
            summary: session.summary,
            said: session.said ?? 0,
            startedAt: session.startedAt,
            updatedAt: session.updatedAt,
            ...(session.threadId === undefined ? {} : { threadId: session.threadId }),
            ...(session.closure === undefined ? {} : { closed: closedOf(session.closure, names) }),
            ...(task === undefined ? {} : { task: { id: task.id, status: task.status, root: task.parentId === undefined } }),
        };
    });
};

export type SessionCompleted =
    | { readonly kind: "completed"; readonly closure: SessionClosure }
    /** 없는 세션이거나 볼 수 없다. 프로젝트의 일하는 세션이 아니면(채널 세션 · DM) 없는 것으로 본다 */
    | { readonly kind: "missing" }
    /** 그 채널의 구성원이 아니다 */
    | { readonly kind: "not-member" }
    /** 다른 사람이 만든 프로젝트의 세션이다 */
    | { readonly kind: "view-only" }
    /** 사람이 부른 것이 아니다 */
    | { readonly kind: "invalid" };

/**
 * 사람이 세션의 「완료하기」를 눌러 그 세션을 끝낸다(2026-12-09). 끝낸 이는 그 사람이고 결과는 빈다.
 *
 * ⚠ 뿌리 메시지 아래 선 세션은 아직 뿌리째 끝낸다(`completeThread`: 작업의 완료 · 코디네이터의 알림까지). 뿌리 없는 세션은 세션만 끝내고, 그 알림은 PR-B2 가 잇는다.
 */
export const completeSession = async (sessionId: string, config: KernelConfig, now: Date = new Date()): Promise<SessionCompleted> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return { kind: "invalid" };
    }

    const session = await sessionSummary(sessionId, config);

    if (session === undefined || session.projectId === undefined || session.channel !== undefined)
    {
        return { kind: "missing" };
    }

    if (!await controlsSession(sessionId, config))
    {
        return { kind: "view-only" };
    }

    if (session.threadId !== undefined)
    {
        const done = await completeThread(session.threadId, config, now);

        return done.kind === "completed" ? { kind: "completed", closure: { at: done.closure.at, by: done.closure.by, result: done.closure.result } } : done;
    }

    const closed = await config.store.closeSession(config.tenantId, sessionId, { at: now.toISOString(), by: { type: "user", userId: person.userId }, result: "" });

    return closed?.closure === undefined ? { kind: "missing" } : { kind: "completed", closure: closed.closure };
};
