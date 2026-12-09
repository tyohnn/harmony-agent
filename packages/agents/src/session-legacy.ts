import type { ChannelMessage, ThreadClosure } from "./channel";
import type { SessionRecord } from "./store-sessions";
import type { Task } from "./task";

/**
 * 뿌리 메시지(채널 스레드)에 있던 것을 그 아래 세션으로 옮기기(2026-12-09, 뿌리 메시지 층 걷기 PR-B1). 파일 DB 가 열 때마다 호출하고, Postgres 는 같은 일을
 * 마이그레이션(`20261209001000_sessions_take_root_work.sql`)이 한다. 두 길이 같은 규칙이다.
 *
 * ⚠ 이미 채운 칸은 건드리지 않는다. 그래서 두 번 옮겨도 같고, 양쪽 쓰기가 선 뒤에 남은 줄만 채운다.
 * ⚠ 같은 조직의 뿌리 메시지만 본다. 뿌리가 프로젝트 채널이 아니면(걷은 팀 채널) 프로젝트 · 작업을 채우지 않는다.
 * ⚠ 작업은 그 뿌리를 스레드로 가진 작업이 하나뿐이고 세션과 같은 프로젝트일 때만 가리킨다. 한 작업에 같은 에이전트의 세션이 이미 있으면(INV-AGENT-02)
 *    먼저 연 세션(연 때 → 번호 차례) 하나만 가리킨다.
 */
export interface SessionWorkRows
{
    readonly sessions: Readonly<Record<string, SessionRecord>>;
    readonly channelMessages: ReadonlyArray<ChannelMessage>;
    readonly threadClosures: Readonly<Record<string, ThreadClosure>>;
    readonly tasks: Readonly<Record<string, Task>>;
}

/** 뿌리 글의 첫 줄에서 맡긴 멘션(`@이름 `)을 뺀 제목. 빼고 나면 빈 글이면 `undefined` 다 */
export const rootTitle = (text: string): string | undefined =>
{
    const first = text.split("\n").find((line) => line.trim() !== "")?.trim() ?? "";
    const title = first.replace(/^(@\S+(\s+|$))+/u, "").trim();

    return title === "" ? undefined : title;
};

const byOpening = (left: SessionRecord, right: SessionRecord): number => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);

export const withSessionWork = (rows: SessionWorkRows): Record<string, SessionRecord> =>
{
    const roots = new Map(rows.channelMessages.map((message) => [`${message.tenantId}/${message.id}`, message] as const));
    const closures = new Map(Object.values(rows.threadClosures).map((closure) => [`${closure.tenantId}/${closure.messageId}`, closure] as const));
    const tasksOfRoot = new Map<string, Array<Task>>();

    for (const task of Object.values(rows.tasks))
    {
        if (task.threadId !== undefined)
        {
            const key = `${task.tenantId}/${task.threadId}`;

            tasksOfRoot.set(key, [...(tasksOfRoot.get(key) ?? []), task]);
        }
    }

    const taken = new Set(Object.values(rows.sessions).flatMap((session) => (session.taskId === undefined || session.instanceId === undefined ? [] : [`${session.tenantId}/${session.taskId}/${session.instanceId}`])));
    const result: Record<string, SessionRecord> = { ...rows.sessions };

    for (const [key, session] of Object.entries(rows.sessions).sort(([, left], [, right]) => byOpening(left, right)))
    {
        const root = session.threadId === undefined ? undefined : roots.get(`${session.tenantId}/${session.threadId}`);

        if (root === undefined)
        {
            continue;
        }

        const projectId = session.projectId ?? (root.channel.kind === "project" ? root.channel.projectId : undefined);
        const title = session.title === undefined || session.title === "" ? rootTitle(root.text) : undefined;
        const closure = session.closure === undefined ? closures.get(`${session.tenantId}/${root.id}`) : undefined;
        const candidates = tasksOfRoot.get(`${session.tenantId}/${root.id}`) ?? [];
        const task = session.taskId === undefined && candidates.length === 1 && candidates[0]?.projectId === projectId ? candidates[0] : undefined;
        const slot = task === undefined || session.instanceId === undefined ? undefined : `${session.tenantId}/${task.id}/${session.instanceId}`;
        const tie = task !== undefined && (slot === undefined || !taken.has(slot));

        if (slot !== undefined && tie)
        {
            taken.add(slot);
        }

        result[key] = {
            ...session,
            ...(projectId === undefined ? {} : { projectId }),
            ...(title === undefined ? {} : { title }),
            ...(closure === undefined ? {} : { closure: { at: closure.at, by: closure.by, result: closure.result } }),
            ...(tie && task !== undefined ? { taskId: task.id } : {}),
        };
    }

    return result;
};
