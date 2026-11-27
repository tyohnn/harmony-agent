import { canApprove } from "@os-playground/agents";
import { fold, type Decision, type SessionEvent } from "@os-playground/session";

import { wakeOnNotes } from "./channel-session";
import { recordThreadTurn } from "./channel-wake";
import { noteStoppedTurn } from "./task-watch";
import { settleAgentTurn } from "./workflow/agent-node";
import { kernelEnv, kernelFor, type KernelConfig } from "./config";
import { approvalToken, durablePort, type DurablePort, type DurableTurn } from "./durable-port";
import { captureTurn } from "./memory-capture";
import { controlsSession } from "./project-control";
import { answer as answerHere, approverOf, contextOf, live, loadSession, type Answered, type LiveSession, type PreparedMessage, type QueuedItem, type TurnHandle } from "./registry";
import type { RunContext } from "./run";
import { catchUp, markDrifted, TAIL_MS } from "./session-tail";
import { carryNote, type ParkedAsk, type SliceOutcome } from "./slice";
import { briefTurn, realTurn } from "./turn-real";
import { turnOptionsFor } from "./turn-options";

/**
 * 턴을 Workflow 의 단계로 나눠 실행하는 커널 쪽 몸통(2026-11-07, PR 3). 워크플로(`apps/shell/src/workflows/session-turn.ts`)는 이 함수들을 단계로 호출한다.
 *
 * ⚠ **턴을 연 인스턴스는 턴을 실행하지 않는다.** `user.said` 를 내고 실행을 연 뒤 돌아온다(`handOff`). 그 세션의 메모리에는 실행되는 턴이 없으므로
 *    `whenIdle` 이 곧바로 돌아오고, 큐 소비 함수가 턴을 기다리지 않는다.
 * ⚠ **실행되는 턴은 DB 가 말한다(`turnOpen`).** 마지막 `user.said` 뒤에 끝(`session.finished` · `session.failed` · `turn.interrupted`)이 없으면 실행된다.
 *    그동안 온 말과 승인의 답은 턴을 실행하는 인스턴스가 아니면 DB 에 바로 덧붙이고(`appendRemote`) 이어 읽는다. 메모리에 먼저 넣으면 DB 와 턴이 어긋난다.
 * ⚠ **조각은 끝날 때 그 세션을 어긋난 것으로 적는다.** 조각이 실행되는 동안 다른 인스턴스가 덧붙인 이벤트가 메모리에 없으므로, 다음 이어 읽기가 DB 에서 통째로 다시 맞춘다.
 * ⚠ 조각이 실행되는 동안 승인의 답이나 멈춤이 다른 인스턴스로 오면 그 인스턴스가 DB 에 적고, 조각은 `TAIL_MS` 마다 DB 를 읽어 기다리던 질문을 풀거나 멈춘다(`watchLedger`).
 *    그 답은 이미 DB 에 있으므로 조각이 다시 적지 않는다.
 */
export interface SliceInput extends DurableTurn
{
    /** 몇 번째 조각인지(0부터) */
    readonly slice: number;
    /** 앞 조각의 결과. 첫 조각에는 없다 */
    readonly previous?: Extract<SliceOutcome, { kind: "sliced" }>;
    /** 앞 조각이 맡겨 둔 질문의 답 */
    readonly answers?: Readonly<Record<string, Decision>>;
}

export interface PendingAnswers
{
    readonly answered: Readonly<Record<string, Decision>>;
    /** 아직 답이 없는 질문. 워크플로가 이 토큰의 훅으로 답을 기다린다 */
    readonly waiting: ReadonlyArray<{ readonly requestId: string; readonly token: string }>;
}

const DEFAULT_SOFT_MS = 10 * 60_000;
const DEFAULT_HARD_MS = 13 * 60_000;
const RESUME_TRIES = 5;

const msOf = (raw: string | undefined, fallback: number): number =>
{
    const parsed = Number(raw);

    return raw !== undefined && Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const configOf = (turn: Pick<DurableTurn, "tenantId" | "principal">): KernelConfig => kernelFor(turn.tenantId, turn.principal, kernelEnv());

const eventsOf = (session: LiveSession): ReadonlyArray<SessionEvent> => session.events.map((timed) => timed.event);

/** DB 에서 그 세션의 턴이 아직 실행되는지. 마지막 사람의 메시지 뒤에 끝이 없으면 실행된다 */
export const turnOpen = (events: ReadonlyArray<SessionEvent>): boolean =>
{
    const said = events.map((event) => event.kind).lastIndexOf("user.said");

    return said >= 0 && !events.slice(said).some((event) => event.kind === "session.finished" || event.kind === "session.failed" || event.kind === "turn.interrupted");
};

/** 사람의 메시지 하나를 이벤트로. 대기열에서 온 말이면 그 번호를 단다 */
export const saidOf = (message: PreparedMessage, queueId?: string): Extract<SessionEvent, { kind: "user.said" }> => ({
    kind: "user.said",
    text: message.text,
    ...(queueId === undefined ? {} : { queueId }),
    ...(message.options === undefined ? {} : { options: message.options }),
    ...(message.attachments.length === 0 ? {} : { attachments: message.attachments }),
    ...(message.excerpts.length === 0 ? {} : { excerpts: message.excerpts }),
    ...(message.mentions === undefined ? {} : { mentions: message.mentions }),
    ...(message.relay === undefined ? {} : { relay: message.relay }),
    ...(message.by === undefined ? {} : { by: message.by }),
    ...(message.inbound === undefined ? {} : { inbound: message.inbound }),
    ...(message.comment === undefined ? {} : { comment: message.comment }),
    ...(message.wake === true ? { wake: true as const } : {}),
    ...(message.trigger === undefined ? {} : { trigger: message.trigger }),
    ...(message.workflow === undefined ? {} : { workflow: message.workflow }),
});

/** 턴을 실행하지 않는 인스턴스가 이벤트 하나를 DB 에 바로 덧붙이고 이어 읽는다 */
const appendRemote = async (session: LiveSession, config: KernelConfig, event: SessionEvent): Promise<void> =>
{
    await config.store.appendEvent(session.id, { kind: "event", at: Date.now() - session.startedAt, event }, new Date().toISOString());
    await catchUp(session, config);
};

/** 실물 턴을 워크플로에 넘긴다. 턴을 연 쪽이 낸 `user.said` 가 DB 에 닿은 뒤에 연다 */
export const handOff = async (session: LiveSession, port: DurablePort, turn: DurableTurn): Promise<void> =>
{
    await session.persisted;
    await port.start(turn);
};

/**
 * 워크플로가 실행되는 동안 온 말을 대기열에 세운다. 이 인스턴스가 그 턴을 실행하고 있으면 메모리로, 아니면 DB 로 바로 낸다.
 *
 * ⚠ 세운 뒤 턴이 이미 끝났고 그 말을 아무도 꺼내지 않았으면 이 인스턴스가 꺼내 새 턴으로 연다. 끝난 턴의 정리(`settleTurn`)가 대기열을 읽은 뒤에 세운 말이
 *    남지 않게 한다.
 */
export const queueRemote = async (session: LiveSession, config: KernelConfig, port: DurablePort, item: QueuedItem, event: Extract<SessionEvent, { kind: "user.queued" }>): Promise<void> =>
{
    if (session.turn !== undefined)
    {
        contextOf(session, item.text, new AbortController().signal).emit(event);

        return;
    }

    await appendRemote(session, config, event);

    if (!turnOpen(eventsOf(session)) && nextQueued(eventsOf(session))?.queueId === item.queueId)
    {
        await handOff(session, port, begin(session, config, item));
    }
};

/** 꺼내지 않은 대기열의 맨 앞 말. 보낸 메시지(`user.said` 의 `queueId`)와 뺀 말(`user.unqueued`)은 꺼낸 것이다 */
const nextQueued = (events: ReadonlyArray<SessionEvent>): QueuedItem | undefined =>
{
    const taken = new Set(events.flatMap((event) => (event.kind === "user.said" && event.queueId !== undefined ? [event.queueId] : event.kind === "user.unqueued" ? [event.queueId] : [])));
    const queued = events.find((event): event is Extract<SessionEvent, { kind: "user.queued" }> => event.kind === "user.queued" && !taken.has(event.queueId));

    return queued === undefined ? undefined : {
        queueId: queued.queueId,
        text: queued.text,
        attachments: queued.attachments ?? [],
        excerpts: queued.excerpts ?? [],
        ...(queued.mentions === undefined ? {} : { mentions: queued.mentions }),
        ...(queued.options === undefined ? {} : { options: queued.options }),
        ...(queued.relay === undefined ? {} : { relay: queued.relay }),
        ...(queued.by === undefined ? {} : { by: queued.by }),
        ...(queued.inbound === undefined ? {} : { inbound: queued.inbound }),
        ...(queued.comment === undefined ? {} : { comment: queued.comment }),
        ...(queued.wake === true ? { wake: true as const } : {}),
        ...(queued.trigger === undefined ? {} : { trigger: queued.trigger }),
        ...(queued.workflow === undefined ? {} : { workflow: queued.workflow }),
    };
};

/** 대기열의 말로 새 턴을 연다. 실행한 턴의 선택할 것을 정해 `user.said` 를 낸다 */
const begin = (session: LiveSession, config: KernelConfig, item: QueuedItem): DurableTurn =>
{
    const events = eventsOf(session);
    const options = turnOptionsFor(events, item, session.instance?.definition);
    const { options: _sent, queueId, ...rest } = item;
    const message: PreparedMessage = { ...rest, ...(options === undefined ? {} : { options }) };
    const turn: DurableTurn = {
        tenantId: config.tenantId,
        principal: config.principal,
        sessionId: session.id,
        message,
        start: events.length,
        index: events.filter((event) => event.kind === "user.said").length,
        appContext: fold(events).appContext,
    };

    contextOf(session, message.text, new AbortController().signal).emit(saidOf(message, queueId));

    return turn;
};

/**
 * 조각이 실행되는 동안 다른 인스턴스가 DB 에 적은 것을 듣는다. 승인의 답이면 기다리던 질문을 풀고(`echoed` 에 넣어 조각이 다시 적지 않게 한다), 멈춤
 * (`turn.interrupted`)이면 이 턴을 멈춘다. 조각은 멈춤을 내지 않으므로 DB 의 멈춤은 모두 다른 인스턴스가 적은 것이다.
 */
const watchLedger = (session: LiveSession, config: KernelConfig, handle: TurnHandle, echoed: Set<string>): (() => void) =>
{
    let cursor = session.events.length;
    let reading = false;
    const timer = setInterval(() =>
    {
        if (reading)
        {
            return;
        }

        reading = true;
        void config.store.readEvents(session.id, cursor)
            .then(async (entries) =>
            {
                cursor += entries.length;

                for (const { event } of entries)
                {
                    const resolve = event.kind === "permission.answered" ? session.pending.get(event.requestId) : undefined;

                    if (event.kind === "permission.answered" && resolve !== undefined)
                    {
                        session.pending.delete(event.requestId);
                        echoed.add(event.requestId);
                        resolve(event.decision);
                    }

                    if (event.kind === "turn.interrupted" && !handle.abort.signal.aborted)
                    {
                        await handle.interrupt();
                    }
                }
            })
            .catch((error: unknown) => console.error(`[kernel] 조각이 DB 를 읽지 못했어요(${session.id})`, error))
            .finally(() =>
            {
                reading = false;
            });
    }, TAIL_MS);

    timer.unref();

    return () => clearInterval(timer);
};

/**
 * 워크플로가 실행하는 턴을 멈춘다(`turn-controls.ts` 의 `interruptSession`). 이 인스턴스가 그 턴을 실행하지 않으면 DB 에 멈춤을 적어 턴을 닫고,
 * 조각을 실행하는 인스턴스가 그것을 읽어 멈춘다. 워크플로가 끝을 적지 못하고 죽은 턴도 이것으로 닫는다. 실행되는 턴이 없으면 `false`
 */
export const interruptRemote = async (id: string, config: KernelConfig): Promise<boolean> =>
{
    const session = durablePort() === undefined ? undefined : await loadSession(id, config);

    if (session === undefined || session.mode !== "real" || session.turn !== undefined || !turnOpen(eventsOf(session)))
    {
        return false;
    }

    await appendRemote(session, config, { kind: "turn.interrupted" });
    await noteStoppedTurn(session.id, [{ kind: "turn.interrupted" }], config).catch((error: unknown) => console.error(`[kernel] 멈춘 턴을 작업 감시자에게 알리지 못했어요(${session.id})`, error));

    return true;
};

const echoing = (context: RunContext, echoed: Set<string>): RunContext => ({
    ...context,
    emit: (event, raw) =>
    {
        if (event.kind === "permission.answered" && echoed.delete(event.requestId))
        {
            return;
        }

        context.emit(event, raw);
    },
});

/** 앞 조각에서 허락받은 맡겨 둔 질문. 다음 조각에서 같은 호출 한 번을 묻지 않고 통과시킨다 */
const approvedOf = (parked: ReadonlyArray<ParkedAsk>, answers: Readonly<Record<string, Decision>>): { readonly toolName: string; readonly input: unknown } | undefined =>
{
    const allowed = parked.find((ask) => answers[ask.requestId] !== undefined && answers[ask.requestId] !== "deny");

    return allowed === undefined ? undefined : { toolName: allowed.toolName, input: allowed.input };
};

/**
 * 단계 하나: 턴의 조각 하나를 실행한다. DB 에서 세션을 세우고, 첫 조각이면 브리핑을 짓고, 이어 가는 조각이면 앞 조각의 결과와 답으로 이어 가기 글을 짓는다.
 * 마감은 단계를 시작한 때부터 잰다(`KERNEL_SLICE_SOFT_MS` · `KERNEL_SLICE_HARD_MS`, 기본 10분 · 13분).
 */
export const runSlice = async (input: SliceInput, env: NodeJS.ProcessEnv = process.env): Promise<SliceOutcome> =>
{
    const config = configOf(input);
    const session = await loadSession(input.sessionId, config);

    if (session === undefined)
    {
        throw new Error(`세션을 찾지 못했어요(${input.sessionId})`);
    }

    if (session.turn !== undefined)
    {
        throw new Error(`이 인스턴스에서 같은 세션의 턴이 이미 실행되고 있어요(${input.sessionId})`);
    }

    const answers = input.answers ?? {};
    const carry = input.previous === undefined ? undefined : carryNote(input.previous, new Map(Object.entries(answers)));
    const approved = input.previous === undefined ? undefined : approvedOf(input.previous.parked, answers);
    const abort = new AbortController();
    const handle: TurnHandle = { abort, interrupt: async (): Promise<void> => abort.abort() };
    const echoed = new Set<string>();
    const context = echoing(contextOf(session, carry ?? input.message.text, abort.signal), echoed);
    const started = Date.now();

    session.turn = handle;

    const stopWatching = watchLedger(session, config, handle, echoed);

    try
    {
        const briefing = input.slice === 0 ? await briefTurn(session, config, context) : undefined;

        return await realTurn(session, config, context, {
            message: input.message,
            handle,
            appContext: input.appContext,
            ...(briefing === undefined ? {} : { briefing }),
            ...(carry === undefined ? {} : { carry: true }),
            slice: {
                soft: started + msOf(env.KERNEL_SLICE_SOFT_MS, DEFAULT_SOFT_MS),
                hard: started + msOf(env.KERNEL_SLICE_HARD_MS, DEFAULT_HARD_MS),
                ...(approved === undefined ? {} : { approved }),
            },
        });
    }
    finally
    {
        stopWatching();
        session.turn = undefined;
        await session.persisted;
        markDrifted(session);

        for (const resolve of session.idleWaiters.splice(0))
        {
            resolve();
        }
    }
};

/** 단계 하나: 맡겨 둔 질문 가운데 이미 DB 에 답이 있는 것과 아직 기다릴 것을 나눈다 */
export const pendingAnswers = async (turn: DurableTurn, parked: ReadonlyArray<ParkedAsk>): Promise<PendingAnswers> =>
{
    const session = await loadSession(turn.sessionId, configOf(turn));
    const events = session === undefined ? [] : eventsOf(session);
    const answerOf = (requestId: string): Decision | undefined =>
        events.reduce<Decision | undefined>((found, event) => (event.kind === "permission.answered" && event.requestId === requestId ? event.decision : found), undefined);

    return {
        answered: Object.fromEntries(parked.flatMap((ask) => { const decision = answerOf(ask.requestId); return decision === undefined ? [] : [[ask.requestId, decision]]; })),
        waiting: parked.flatMap((ask) => (answerOf(ask.requestId) === undefined ? [{ requestId: ask.requestId, token: approvalToken(turn.sessionId, ask.requestId) }] : [])),
    };
};

/**
 * 단계 하나: 워크플로가 턴을 끝내지 못했을 때 그 턴을 실패로 닫는다. 이미 닫혔으면 아무것도 하지 않는다.
 *
 * ⚠ **보는 판정을 지나지 않고 조직으로만 좁혀 DB 에 바로 적는다.** 턴을 시작한 사람이 그 뒤 채널에서 빠졌어도 턴은 닫혀야 한다. 닫지 못하면 그 세션의 말이
 *    모두 대기열에 서고 아무도 꺼내지 않는다.
 */
export const failTurn = async (turn: DurableTurn, message: string): Promise<void> =>
{
    const config = configOf(turn);
    const record = await config.store.getSession(config.tenantId, turn.sessionId);
    const entries = record === undefined ? [] : await config.store.readEvents(turn.sessionId);

    if (record === undefined || !turnOpen(entries.map((entry) => entry.event)))
    {
        return;
    }

    await config.store.appendEvent(turn.sessionId, { kind: "event", at: Date.now() - Date.parse(record.header.recordedAt), event: { kind: "session.failed", message } }, new Date().toISOString());

    const cached = live().get(turn.sessionId);

    if (cached !== undefined)
    {
        markDrifted(cached);
    }
};

/**
 * 단계 하나: 끝난 턴을 정리한다. 채널 스레드에 알리고 메모리의 날것으로 쌓은 뒤(`turns.ts` 의 `settleThread` 와 같다), 대기열에 다음 메시지가 있으면
 * 그 말로 새 턴을 열어 돌려준다. 없고 코디네이터의 채널 세션이면 쌓인 스레드 끝 알림으로 실행한다.
 */
export const settleTurn = async (turn: DurableTurn): Promise<DurableTurn | undefined> =>
{
    const config = configOf(turn);
    const session = await loadSession(turn.sessionId, config);

    if (session === undefined)
    {
        return undefined;
    }

    const events = eventsOf(session).slice(turn.start);

    if (events.some((event) => event.kind === "session.finished" || event.kind === "session.failed"))
    {
        const closed = await recordThreadTurn(session.id, config).catch((error: unknown) => console.error(`[kernel] 끝난 스레드를 알리지 못했어요(${session.id})`, error));

        await captureTurn({ sessionId: session.id, seat: session.seat, ...(session.instance === undefined ? {} : { instanceId: session.instance.record.id }), events, turn: turn.index, closed: closed !== undefined }, config)
            .catch((error: unknown) => console.error(`[kernel] 턴을 메모리의 날것으로 쌓지 못했어요(${session.id})`, error));
    }

    // ⚠ 담당한 작업 스레드의 턴이 실패하거나 멈췄으면 작업 감시자가 그 작업의 담당을 놓게 한다(2026-11-23, 3단계)
    await noteStoppedTurn(session.id, events, config).catch((error: unknown) => console.error(`[kernel] 멈춘 턴을 작업 감시자에게 알리지 못했어요(${session.id})`, error));

    // ⚠ 워크플로가 맡긴 말로 시작한 턴이면 결과를 그 실행의 자리에 넘긴다(2026-11-27, `turns.ts` 와 같다)
    await settleAgentTurn(session.id, events, config).catch((error: unknown) => console.error(`[kernel] 워크플로에 에이전트의 결과를 넘기지 못했어요(${session.id})`, error));

    const next = nextQueued(eventsOf(session));

    if (next === undefined)
    {
        if (session.channel !== undefined)
        {
            await wakeOnNotes(session.channel, session.id, config).catch((error: unknown) => console.error(`[kernel] 채널 세션을 실행하지 못했어요(${session.id})`, error));
        }

        return undefined;
    }

    const opened = begin(session, config, next);

    await session.persisted;

    return opened;
};

/** 그 질문이 맡겨진 뒤인지. 질문 뒤에 사람의 답을 기다리느라 멈춘 조각(`turn.sliced` 의 `approval`)이 있으면 맡겨졌다 */
const parkedIn = (events: ReadonlyArray<SessionEvent>, requestId: string): boolean =>
{
    const asked = events.findIndex((event) => event.kind === "permission.asked" && event.requestId === requestId);

    return asked >= 0 && events.slice(asked).some((event) => event.kind === "turn.sliced" && event.reason === "approval");
};

const resumeSoon = async (port: DurablePort, token: string, decision: Decision): Promise<void> =>
{
    for (let tries = 0; tries < RESUME_TRIES; tries += 1)
    {
        if (tries > 0)
        {
            await new Promise((resolve) => setTimeout(resolve, TAIL_MS));
        }

        if (await port.resume(token, decision))
        {
            return;
        }
    }

    console.warn(`[kernel] 맡겨 둔 질문의 훅을 찾지 못했어요(${token}). 워크플로가 DB 의 답을 읽는다`);
};

/**
 * 승인의 답(`registry.ts` 의 `answer` 를 감싼다). 이 인스턴스가 그 질문을 기다리지 않고 워크플로가 턴을 실행하면, 그 턴을 시작한 사람인지 DB 로 판정한 뒤
 * 답을 DB 에 적고, 질문이 맡겨졌으면 그 훅에 넘긴다.
 */
export const answer = async (id: string, requestId: string, decision: Decision, config: KernelConfig): Promise<Answered> =>
{
    const here = await answerHere(id, requestId, decision, config);
    const port = durablePort();

    if (here !== "missing" || port === undefined)
    {
        return here;
    }

    const session = await loadSession(id, config);
    const events = session === undefined ? [] : eventsOf(session);
    const waiting = events.some((event) => event.kind === "permission.asked" && event.requestId === requestId)
        && !events.some((event) => event.kind === "permission.answered" && event.requestId === requestId);

    if (session === undefined || !waiting || !turnOpen(events))
    {
        return "missing";
    }

    if (!await controlsSession(id, config))
    {
        return "view-only";
    }

    if (!canApprove(config.principal, approverOf(session.events, requestId)))
    {
        return "not-starter";
    }

    await appendRemote(session, config, { kind: "permission.answered", requestId, decision });

    if (parkedIn(eventsOf(session), requestId))
    {
        await resumeSoon(port, approvalToken(id, requestId), decision);
    }

    return "answered";
};
