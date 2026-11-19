
import { canSeeSession, composeDmBriefing, dmPendingNotes, noteEnding, systemPrincipal, threadTitle, type Briefing, type SessionRecord } from "@os-playground/agents";
import { fold, THREAD_DONE_TOOL, threadDone, type Relay, type SessionEvent, type SessionStatus } from "@os-playground/session";

import { rosterOf, seatOf } from "./access";
import { kernelFor, personOf, type KernelConfig } from "./config";
import { emitter, flushSession, liveIn, loadSession, type LiveSession } from "./registry";
import { appendThreadClosed, dmThreadTopics } from "./thread-notes";
import { sendMessage, startInstanceSession, type OutgoingMessage, type StartedSession } from "./turns";

/**
 * DM 의 스레드(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * ⚠ **DM 스레드는 그 DM 과 같은 배포 · 같은 사람 · 같은 자리의 세션이다.** 머리의 `dmThread` 가 DM 세션을 가리키고, 연 사람(`openedBy`)은 늘 DM 을 연
 *    사람이다. 그래서 청중 · 디스크 · DM 공간 · 메모리가 DM 과 같고, 같은 조직의 다른 사람에게는 보이지 않는다.
 * ⚠ **여는 길은 둘이다.** 사람은 제 DM 의 답에서 연다(`openDmThread`). DM 의 에이전트는 시스템 도구 `thread.open` 을 맡을 이 없이 호출해 연다(`openThreadFromDm`, 2026-11-11 전에는 `dm.thread` 였다).
 * ⚠ **끝남은 그 스레드의 이벤트에서 읽는다**(`@os-playground/session` 의 `threadDone`). 에이전트가 `thread.done` 으로 끝낸 턴이 지나면 DM 에 알림을
 *    붙이고 쉬던 DM 을 실행한다. 사람이 「완료하기」를 누르면 알림만 붙이고 실행하지 않는다. 사람이 이미 그 대화에 있기 때문이다.
 * ⚠ 알림은 `channel.noted` 를 그대로 쓰고 `threadId` 에 스레드 세션의 번호를 싣는다. 녹화 파일에는 적지 않는다.
 */
export const DM_WAKE_TEXT = [
    "DM 에서 연 스레드가 끝났다는 알림이 왔다. 브리핑의 「끝난 스레드」에서 어느 스레드가 무엇을 마쳤는지 읽는다.",
    "사람에게 알릴 것이 있으면 한두 줄로 알리고, 없으면 한 줄로 답하고 끝낸다.",
].join("\n");

const asSystem = (config: KernelConfig): KernelConfig => ({ ...config, principal: systemPrincipal("channel") });

/** DM 을 연 사람으로 호출하는 설정. 스레드의 연 사람이 늘 DM 을 연 사람이 되게 한다 */
const asOwner = async (dm: SessionRecord, config: KernelConfig): Promise<KernelConfig | undefined> =>
{
    const member = (await config.store.listMembers(config.tenantId)).find((each) => each.userId === dm.openedBy);

    return member === undefined ? undefined : kernelFor(config.tenantId, { kind: "person", userId: member.userId, role: member.role, name: member.name ?? "" }, config);
};

/** 그 번호의 DM 세션. DM 이 아니거나 보관했거나 연 사람이 없으면 `undefined` 다 */
const dmRecord = async (dmId: string, config: KernelConfig): Promise<SessionRecord | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, dmId);

    return record !== undefined && record.header.dm === true && !record.archived && record.instanceId !== undefined && record.openedBy !== undefined ? record : undefined;
};

const open = async (dm: SessionRecord, title: string, message: OutgoingMessage, config: KernelConfig, turn?: number): Promise<StartedSession | "missing"> =>
{
    const owner = await asOwner(dm, config);

    if (owner === undefined || dm.instanceId === undefined)
    {
        return "missing";
    }

    const started = await startInstanceSession(dm.instanceId, message, owner, { dmThread: { parent: dm.id, title, ...(turn === undefined ? {} : { turn }) }, title });

    return started ?? "missing";
};

/**
 * 사람이 제 DM 에서 스레드를 연다. 남의 DM · 없는 DM · 보관한 DM 은 `missing` 이다(거절과 없음을 구분하지 않는다). `turn` 은 스레드를 연 DM 의 답의
 * 턴이고, 제목은 사람의 메시지의 첫 줄이다.
 */
export const openDmThread = async (dmId: string, message: OutgoingMessage & { readonly turn?: number }, config: KernelConfig): Promise<StartedSession | "missing"> =>
{
    const person = personOf(config);
    const dm = await dmRecord(dmId, config);

    if (person === undefined || dm === undefined || dm.openedBy !== person.userId)
    {
        return "missing";
    }

    const { turn, ...outgoing } = message;

    return open(dm, threadTitle(outgoing.text, []) || "스레드", outgoing, config, turn);
};

/**
 * DM 의 에이전트가 시스템 도구로 스레드를 연다. 호출한 세션이 DM 이 아니면 `missing` 이다. 스레드의 첫 메시지는 브리프다.
 *
 * ⚠ **브리프는 사람의 메시지가 아니라 DM 의 에이전트가 전한 말이다**(보안 리뷰 2026-11-08). 꼬리표(`relay`, `via: "thread.open"`)를 달아 보내 보낸 이(`by`)가
 *    서지 않는다. 연 사람(`openedBy`)만 DM 을 연 사람이다.
 */
export const openThreadFromDm = async (dmId: string, input: { readonly title: string; readonly brief: string; readonly relay: Relay }, config: KernelConfig): Promise<StartedSession | "missing"> =>
{
    const dm = await dmRecord(dmId, config);

    return dm === undefined ? "missing" : open(dm, input.title.trim(), { text: input.brief.trim(), relay: input.relay }, config);
};

/** DM 스레드 하나의 요약. 화면의 본문 카드와 「스레드」 사이드 패널이 쓴다 */
export interface DmThreadSummary
{
    readonly id: string;
    readonly title: string;
    readonly done: boolean;
    /** 스레드 세션의 상태. 「내 답변 대기 중 · 진행 중」을 나눈다 */
    readonly status: SessionStatus;
    /** 답글 수: 사람의 메시지와 끝난 턴의 답 */
    readonly replies: number;
    /** 마지막 답의 첫 줄이나 실패의 이유 */
    readonly summary: string;
    /** 사람이 DM 의 답에서 열었으면 그 답의 턴 */
    readonly turn?: number;
    readonly createdAt: string;
    readonly updatedAt: string;
}

const eventsOf = async (id: string, config: KernelConfig): Promise<ReadonlyArray<SessionEvent>> =>
{
    const live = await liveIn(config, id);

    return live === undefined ? (await config.store.readEvents(id)).map((entry) => entry.event) : live.events.map((timed) => timed.event);
};

/** 그 DM 의 스레드를 연 차례로 준다. 호출하는 쪽이 그 DM 을 볼 수 없으면 `undefined` 다 */
export const dmThreadsOf = async (dmId: string, config: KernelConfig): Promise<ReadonlyArray<DmThreadSummary> | undefined> =>
{
    const dm = await dmRecord(dmId, config);

    if (dm === undefined || (config.principal.kind !== "system" && !canSeeSession(config.principal, await seatOf(dm, config), await rosterOf(config))))
    {
        return undefined;
    }

    const threads = (await config.store.listSessions(config.tenantId, { instanceId: dm.instanceId, archived: false })).filter((record) => record.header.dmThread?.parent === dm.id);

    return Promise.all([...threads].reverse().map(async (record): Promise<DmThreadSummary> =>
    {
        const events = await eventsOf(record.id, config);
        const view = fold(events);
        const lastReply = [...view.turns].reverse().find((turn) => turn.kind === "replied");

        return {
            id: record.id,
            title: record.header.dmThread?.title ?? record.title ?? record.header.prompt,
            done: threadDone(events),
            status: view.status,
            replies: view.turns.filter((turn) => turn.kind === "said" || turn.kind === "replied").length,
            summary: view.error ?? (lastReply?.kind === "replied" ? lastReply.text.split("\n")[0] ?? "" : ""),
            ...(record.header.dmThread?.turn === undefined ? {} : { turn: record.header.dmThread.turn }),
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
        };
    }));
};

/**
 * 그 DM 에서 에이전트가 `thread.open` 으로 연 스레드 가운데 끝나지 않은 것의 수(2026-11-11). `thread.open` 이 도메인의 상한(`OWN_THREAD_LIMIT`)과 견준다.
 * 에이전트가 연 스레드는 첫 메시지에 꼬리표(`relay`)가 달려 있어, 사람이 제 DM 의 답에서 연 스레드(`openDmThread`)와 가린다. 끝남은 이벤트에서 읽으므로(`threadDone`)
 * 끝났다가 사람이 답해 다시 열린 스레드는 다시 센다. 없는 DM 이면 0이다.
 */
export const openOwnDmThreads = async (dmId: string, config: KernelConfig): Promise<number> =>
{
    const dm = await dmRecord(dmId, config);

    if (dm === undefined)
    {
        return 0;
    }

    const threads = (await config.store.listSessions(config.tenantId, { instanceId: dm.instanceId, archived: false })).filter((record) => record.header.dmThread?.parent === dm.id);
    const open = await Promise.all(threads.map(async (record) =>
    {
        const events = await eventsOf(record.id, config);
        const first = events.find((event) => event.kind === "user.said");

        return first?.kind === "user.said" && first.relay !== undefined && !threadDone(events);
    }));

    return open.filter((each) => each).length;
};

/** DM 이 쉬고 있고 대기열이 비었고 전하지 않은 알림이 있으면 실행한다 */
const wakeIfIdle = async (dm: LiveSession, config: KernelConfig): Promise<boolean> =>
    dm.turn === undefined && dm.queue.length === 0 && dmPendingNotes(dm.events.map((timed) => timed.event)).length > 0 && (await sendMessage(dm.id, { text: DM_WAKE_TEXT }, config)) === "sent";

/**
 * DM 에 끝난 스레드의 알림을 붙인다. `wake` 면 쉬던 DM 을 실행한다. 같은 번호(`id`, 로그 번호에서 짓는다)의 알림이 이미 섰으면 다시 붙이지 않는다
 */
const noteToDm = async (thread: SessionRecord, note: { readonly id: string; readonly at: string; readonly agent: string; readonly result?: string; readonly by?: string; readonly ending?: ReturnType<typeof noteEnding> }, wake: boolean, config: KernelConfig): Promise<boolean> =>
{
    const parent = thread.header.dmThread?.parent;
    const system = asSystem(config);
    const dm = parent === undefined ? undefined : await loadSession(parent, system);

    if (dm === undefined || thread.header.dmThread === undefined)
    {
        return false;
    }

    if (dm.events.some(({ event }) => event.kind === "channel.noted" && event.id === note.id))
    {
        return true;
    }

    const title = thread.header.dmThread.title;

    emitter(dm, false)({
        kind: "channel.noted",
        id: note.id,
        at: note.at,
        threadId: thread.id,
        title,
        agent: note.agent,
        line: `「${title}」`,
        ...(note.result === undefined ? {} : { result: note.result }),
        ...(note.by === undefined ? {} : { by: note.by }),
        ...(note.ending === undefined ? {} : note.ending),
    });

    return wake ? wakeIfIdle(dm, system) : true;
};

const agentName = async (instanceId: string | undefined, config: KernelConfig): Promise<string> =>
    (instanceId === undefined ? undefined : (await config.store.getInstance(config.tenantId, instanceId))?.name) ?? "에이전트";

/** 결과 한두 줄. 그 턴에 성공한 `thread.done` 의 넣은 값이다 */
const resultOf = (turn: ReadonlyArray<SessionEvent>): string | undefined =>
{
    const calls = new Map(turn.flatMap((event) => (event.kind === "tool.called" && event.name === THREAD_DONE_TOOL && event.parentToolUseId === undefined ? [[event.toolUseId, event.input] as const] : [])));
    const input = turn.flatMap((event) => (event.kind === "tool.returned" && !event.isError ? [calls.get(event.toolUseId)] : [])).find((each) => each !== undefined);

    return typeof input === "object" && input !== null && "result" in input && typeof input.result === "string" ? input.result : undefined;
};

/**
 * DM 스레드의 턴이 끝났을 때 호출한다(`turns.ts`). 그 턴에 스레드가 끝났으면 조직의 로그에 `thread.closed` 를 덧붙이고 곧바로 넘긴다(2026-11-19,
 * 알림은 소비자 `thread-notes.ts` 가 `noteClosedDmThread` 로 넘긴다). 중간 턴은 덧붙이지 않는다. 덧붙였으면 `true` 다.
 */
export const recordDmThreadTurn = async (sessionId: string, turn: ReadonlyArray<SessionEvent>, all: ReadonlyArray<SessionEvent>, config: KernelConfig, now: Date = new Date()): Promise<boolean> =>
{
    const thread = await config.store.getSession(config.tenantId, sessionId);
    const parent = thread?.header.dmThread?.parent;

    if (parent === undefined || !threadDone(all) || resultOf(turn) === undefined)
    {
        return false;
    }

    await flushSession(sessionId);
    await appendThreadClosed(dmThreadTopics(sessionId, parent), now, config);

    return true;
};

/**
 * 끝난 DM 스레드의 알림을 DM 에 넘긴다(소비자 `thread-notes.ts` 가 `thread.closed` 하나마다 호출한다). 그 스레드의 이벤트에서 끝남을 다시 읽는다:
 * 사람의 「완료하기」면 누른 사람과 함께 알림만 붙이고, 에이전트의 `thread.done` 이면 결과와 마지막 답을 알리고 쉬던 DM 을 실행한다. 그사이 다시 열렸으면 넘기지 않는다.
 */
export const noteClosedDmThread = async (thread: SessionRecord, note: { readonly id: string; readonly at: string }, config: KernelConfig): Promise<boolean> =>
{
    const events = await eventsOf(thread.id, asSystem(config));

    if (!threadDone(events))
    {
        return false;
    }

    const turn = events.slice(Math.max(0, events.map((event) => event.kind).lastIndexOf("user.said")));
    const completed = [...turn].reverse().find((event) => event.kind === "thread.completed");
    const agent = await agentName(thread.instanceId, config);

    if (completed?.kind === "thread.completed")
    {
        return noteToDm(thread, { ...note, agent, by: completed.by }, false, config);
    }

    const result = resultOf(turn);

    return noteToDm(thread, { ...note, agent, ...(result === undefined ? {} : { result }), ending: noteEnding(turn) }, true, config);
};

/** DM 의 턴이 끝나고 대기열이 비었을 때 호출한다(`turns.ts`). 그 턴이 실행되는 동안 쌓인 알림이 있으면 한 차례로 넘긴다 */
export const wakeDmOnNotes = async (dmId: string, config: KernelConfig): Promise<boolean> =>
{
    const system = asSystem(config);
    const dm = await liveIn(system, dmId);

    return dm === undefined ? false : wakeIfIdle(dm, system);
};

export type CompletedDmThread = { readonly kind: "completed" } | { readonly kind: "missing" };

/**
 * 사람이 DM 스레드의 「완료하기」를 누른다. DM 을 연 사람만 누르고(남의 스레드는 `missing`), 스레드에 `thread.completed` 를 덧붙이고 조직의 로그에
 * `thread.closed` 를 남겨 소비자가 DM 에 알림만 붙인다. 실행하지 않는다.
 */
export const completeDmThread = async (threadId: string, config: KernelConfig): Promise<CompletedDmThread> =>
{
    const person = personOf(config);
    const thread = await config.store.getSession(config.tenantId, threadId);
    const parent = thread?.header.dmThread?.parent;
    const live = thread === undefined || person === undefined || thread.openedBy !== person.userId || parent === undefined ? undefined : await loadSession(threadId, config);

    if (thread === undefined || live === undefined || person === undefined || parent === undefined)
    {
        return { kind: "missing" };
    }

    const now = new Date();

    emitter(live, false)({ kind: "thread.completed", at: now.toISOString(), by: person.name });
    // ⚠ 소비자가 DB 에서 그 끝남을 다시 읽으므로 이벤트가 DB 에 덧붙은 뒤에 로그에 남긴다
    await flushSession(threadId);
    await appendThreadClosed(dmThreadTopics(threadId, parent), now, config);

    return { kind: "completed" };
};

/** DM · DM 스레드의 턴에 붙일 브리핑(`channel-briefing.ts` 의 `briefingFor` 가 먼저 호출한다). DM 도 DM 스레드도 아니면 `undefined` 다 */
export const dmBriefingFor = async (session: { readonly id: string; readonly events: ReadonlyArray<{ readonly event: SessionEvent }> }, tools: ReadonlyArray<string>, config: KernelConfig): Promise<Briefing | undefined | "none"> =>
{
    const record = await config.store.getSession(config.tenantId, session.id);
    const events = session.events.map(({ event }) => event);

    if (record?.header.dm === true)
    {
        // ⚠ 턴을 연 말이 이미 들어온 뒤라, 그 말 앞에 쌓인 알림을 싣는다
        const said = events.map((event) => event.kind).lastIndexOf("user.said");

        return composeDmBriefing({ notes: dmPendingNotes(events.slice(0, Math.max(said, 0))), tools }) ?? "none";
    }

    if (record?.header.dmThread !== undefined)
    {
        const first = events.filter((event) => event.kind === "user.said").length <= 1;

        return composeDmBriefing({ thread: { title: record.header.dmThread.title, agent: await agentName(record.instanceId, config), first }, notes: [], tools }) ?? "none";
    }

    return undefined;
};
