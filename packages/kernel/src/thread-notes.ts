import { LOG_RETENTION_DAYS, sessionTopic, THREAD_NOTES_CONSUMER, topicId, type NewTenantEvent, type TenantEvent } from "@os-playground/agents";

import { noteClosedThread } from "./channel-wake";
import type { KernelConfig, KernelEnv } from "./config";
import { noteClosedDmThread } from "./dm-threads";

/**
 * 스레드 끝 알림의 소비자(2026-11-19, `docs/decisions/2026-11-19-조직마다-하나의-순서-있는-로그를-두고-신호와-스레드-끝-알림은-커서로-따라간다.md`).
 * 스레드가 끝나면(에이전트의 `thread.done` 이 든 턴이 끝날 때 · 사람의 「완료하기」) 커널이 조직의 로그에 `thread.closed` 를 덧붙이고, 이 소비자가 저장된 커서
 * 뒤의 `thread.closed` 를 읽어 코디네이터의 채널 세션(채널 스레드) · DM(DM 스레드)에 알림을 넘긴다.
 *
 * - 빠른 길: 덧붙인 직후 같은 프로세스에서 곧바로 넘긴다(`appendThreadClosed`).
 * - 받침: 시계(`/api/cron/tick` · 로컬 30초 시계)가 조직마다 저장된 커서 뒤부터 이어 넘긴다. 넘기기 전에 프로세스가 멈춰도 다음 시계가 넘긴다.
 *
 * ⚠ **이벤트에는 번호와 토픽만 있다.** 결과 줄 · 마지막 답 · 실패 이유는 소비자가 DB(끝남의 기록 · 스레드 세션의 이벤트)에서 다시 읽어 짓는다.
 * ⚠ **알림의 번호는 로그 번호에서 짓는다**(`tenant-log:<번호>`). 빠른 길과 시계가 같은 이벤트를 함께 넘겨도 채널 세션 · DM 에는 알림이 한 번만 선다.
 * ⚠ 커서는 이벤트를 넘긴 뒤 저장된 값이 읽은 커서일 때만 넘어간다. 다른 소비자가 먼저 넘겼으면 이번 차례를 멈춘다(넘긴 알림은 번호로 거른다).
 * ⚠ 지운 이벤트보다 앞의 커서(「다시 맞추기」)면 놓친 끝남을 되살릴 수 없다. 서버 기록에 남기고 커서를 머리로 옮긴다.
 */
const PAGE = 100;

/** 알림의 번호. 같은 로그 이벤트는 늘 같은 번호다 */
export const noteIdOf = (seq: number): string => `tenant-log:${seq}`;

export type ClosedNote =
    | { readonly kind: "channel"; readonly seq: number; readonly record: NonNullable<Awaited<ReturnType<typeof noteClosedThread>>> }
    | { readonly kind: "dm"; readonly seq: number; readonly noted: boolean };

const holder = globalThis as typeof globalThis & { osPlaygroundThreadNotes?: Map<string, Promise<unknown>> };

/** 같은 조직의 넘기기를 이 프로세스 안에서 한 줄로 세운다 */
const inLine = async <T>(tenantId: string, work: () => Promise<T>): Promise<T> =>
{
    holder.osPlaygroundThreadNotes ??= new Map();

    const lines = holder.osPlaygroundThreadNotes;
    const current = (lines.get(tenantId) ?? Promise.resolve()).catch(() => undefined).then(work);
    const settled = current.catch(() => undefined);

    lines.set(tenantId, settled);
    void settled.then(() =>
    {
        if (lines.get(tenantId) === settled)
        {
            lines.delete(tenantId);
        }
    });

    return current;
};

/** `thread.closed` 하나를 넘긴다. 채널 스레드는 뿌리 메시지의 토픽(`thread:`)으로, DM 스레드는 그 스레드 세션의 토픽으로 찾는다 */
const deliver = async (event: TenantEvent, config: KernelConfig): Promise<ClosedNote | undefined> =>
{
    const rootId = event.topics.map((topic) => topicId(topic, "thread")).find((id) => id !== undefined);

    if (rootId !== undefined)
    {
        const record = await noteClosedThread(rootId, { id: noteIdOf(event.seq), at: event.at }, config);

        return record === undefined ? undefined : { kind: "channel", seq: event.seq, record };
    }

    for (const sessionId of event.topics.flatMap((topic) => topicId(topic, "session") ?? []))
    {
        const record = await config.store.getSession(config.tenantId, sessionId);

        if (record?.header.dmThread !== undefined)
        {
            return { kind: "dm", seq: event.seq, noted: await noteClosedDmThread(record, { id: noteIdOf(event.seq), at: event.at }, config) };
        }
    }

    return undefined;
};

/** 그 조직의 저장된 커서 뒤에 쌓인 끝난 스레드를 넘긴다. 이번에 넘긴 알림을 돌려준다 */
export const deliverThreadNotes = async (config: KernelConfig): Promise<ReadonlyArray<ClosedNote>> => inLine(config.tenantId, async () =>
{
    const delivered: Array<ClosedNote> = [];

    for (;;)
    {
        const cursor = await config.store.readLogCursor(THREAD_NOTES_CONSUMER, config.tenantId);
        const read = await config.store.readTenantEvents(config.tenantId, cursor, PAGE);

        if (read.reset)
        {
            console.error(`[kernel] 스레드 끝 알림의 커서(${cursor})가 보관 기한보다 앞서 있어 머리(${read.head})로 옮겨요`);
            await config.store.advanceLogCursor(THREAD_NOTES_CONSUMER, config.tenantId, cursor, read.head);

            return delivered;
        }

        for (const event of read.events.filter((each) => each.kind === "thread.closed"))
        {
            const note = await deliver(event, config).catch((error: unknown) =>
            {
                console.error(`[kernel] 끝난 스레드를 알리지 못했어요(${event.seq})`, error);

                return undefined;
            });

            if (note !== undefined)
            {
                delivered.push(note);
            }
        }

        const last = read.events.at(-1)?.seq;

        if (last === undefined || !(await config.store.advanceLogCursor(THREAD_NOTES_CONSUMER, config.tenantId, cursor, last)) || read.events.length < PAGE)
        {
            return delivered;
        }
    }
});

/**
 * 스레드가 끝났다고 로그에 `thread.closed` 를 덧붙이고, 같은 프로세스에서 곧바로 넘긴다(빠른 길). 덧붙인 이벤트를 돌려준다.
 * 넘기기가 실패해도 이벤트는 남아 시계가 넘긴다.
 */
export const appendThreadClosed = async (topics: ReadonlyArray<string>, at: Date, config: KernelConfig): Promise<TenantEvent> =>
{
    const event: NewTenantEvent = { kind: "thread.closed", topics, at: at.toISOString() };
    const appended = await config.store.appendTenantEvent(config.tenantId, event);

    await deliverThreadNotes(config).catch((error: unknown) => console.error(`[kernel] 끝난 스레드를 곧바로 넘기지 못했어요(${appended.seq})`, error));

    return appended;
};

/** DM 스레드의 토픽. 그 스레드 세션이 먼저다 */
export const dmThreadTopics = (threadId: string, parentId: string): ReadonlyArray<string> => [sessionTopic(threadId), sessionTopic(parentId)];

/** 보관 기한(7일)이 지난 로그를 모든 조직에서 지운다. 시계가 호출한다 */
export const pruneLog = async (env: KernelEnv, now: Date): Promise<number> =>
    env.store.pruneTenantEvents(new Date(now.getTime() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString());
