import { readFileSync } from "node:fs";
import { join } from "node:path";

import { canApprove, type AgentConfig, type Instance, type SessionRecord, type SessionSeat } from "@os-playground/agents";
import { speakerOf, type Answers, type Attachment, type ChannelInbound, type Decision, type Places, type RecordingEntry, type Relay, type SessionEvent, type SpeakerRef, type TimedEvent, type TurnOptions } from "@os-playground/session";

import { seatOf, seesSeat, type SeatSource } from "./access";
import { type KernelConfig, type KernelMode } from "./config";
import type { RunContext } from "./run";
import { seatKey } from "./runner/host";
import { seatPlaces } from "./seats";
import { notifyApps } from "./webhooks";
import { workspacePath } from "./workspace";

/**
 * 도는 세션의 자리. 도는 세션은 프로세스의 메모리에, 세션과 지난 사건은 장부(`config.store`)에 둔다.
 *
 * ⚠ 서버가 다시 뜨면 메모리는 비고, 세션을 처음 찾을 때 장부에서 다시 세운다. 그래서 지난 세션도 열어 보고 이어 말할 수 있다.
 * ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 도는 세션을 잃지 않는다.
 * ⚠ **사건은 낸 차례대로 장부에 덧붙인다.** 덧붙이기는 세션마다 한 줄로 이어 기다리므로(`persisted`) 차례가 섞이지 않는다.
 *    장부에 쓰지 못하면 화면은 그대로 흐르고 실패는 로그로만 남는다.
 * ⚠ 실물 세션의 녹취(`recordings/`)는 이 프로세스에서 연 세션만 적는다. 서버가 다시 뜬 뒤 이어 간 차례는 장부에만 남는다.
 * ⚠ 장부에 덧붙인 사건이 앱의 웹훅이 될 만하면 구독한 앱에 알린다(`webhooks.ts`). 훅은 웹훅이 되지 않는다.
 */
export type Listener = (timed: TimedEvent, index: number) => void;

/** 보낼 준비가 된 말. 첨부는 이미 작업 폴더에 두었다 */
export interface PreparedMessage
{
    readonly text: string;
    readonly options?: TurnOptions;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly excerpts: ReadonlyArray<string>;
    /** 에이전트가 전한 말이면 그 꼬리표(10c-4) */
    readonly relay?: Relay;
    /** 창의 사람이 보낸 말이면 그 사람(12b). 그 말로 시작한 차례의 승인은 이 사람만 한다 */
    readonly by?: SpeakerRef;
    /** 사람이 채널에서 남겨 코디네이터의 채널 세션에 온 말이면 그 스레드와 사람(10c-5) */
    readonly inbound?: ChannelInbound;
}

export interface QueuedItem extends PreparedMessage
{
    readonly queueId: string;
}

/** 도는 차례의 손잡이. 멈춤 단추가 `interrupt` 를 부른다 */
export interface TurnHandle
{
    readonly abort: AbortController;
    interrupt: () => Promise<void>;
    /**
     * 백그라운드 작업 하나를 멈춘다. 실물 차례가 SDK 의 흐름을 연 뒤에만 있다. 받은 번호(작업 번호 · 띄운 도구 호출의 번호)를
     * 이 차례가 모르면 `false` 이고, SDK 가 거절하면 던진다.
     */
    stopTask?: (id: string) => Promise<boolean>;
}

export interface InstanceBinding
{
    readonly record: Instance;
    readonly definition?: AgentConfig;
}

/** 세션이 묶인 인스턴스와 그 세션이 고정한 정의의 버전을 장부에서 읽는다 */
export const bindingOf = async (config: KernelConfig, record: Pick<SessionRecord, "instanceId" | "agentId" | "agentVersion">): Promise<InstanceBinding | undefined> =>
{
    const instance = record.instanceId === undefined ? undefined : await config.store.getInstance(config.tenantId, record.instanceId);

    if (instance === undefined)
    {
        return undefined;
    }

    const version = record.agentVersion === undefined ? undefined : await config.store.getAgentVersion(config.tenantId, record.agentId ?? instance.agentId, record.agentVersion);

    return { record: instance, ...(version === undefined ? {} : { definition: version.config }) };
};

export interface LiveSession
{
    readonly id: string;
    /** 세션이 선 조직. 메모리의 세션을 번호로 찾을 때 부르는 조직과 견준다(`liveIn`) */
    readonly tenantId: string;
    /** 세션이 선 자리(연 사람 · 선 채널). 누가 이 세션을 볼 수 있는지 판정할 칸이다(`canSeeSession`). 한 번 정해지면 바뀌지 않는다 */
    readonly seat: SessionSeat;
    readonly mode: KernelMode;
    readonly prompt: string;
    readonly places: Places;
    /** 인스턴스의 홈 폴더에서 일하는지. 홈 폴더는 세션마다 새로 펼치지 않는다 */
    readonly home?: boolean;
    /** 인스턴스로 연 세션의 인스턴스 · 고정한 정의의 버전 · 메모리 저장소 */
    readonly instance?: InstanceBinding;
    /** 코디네이터의 채널 세션이면 그 채널(`team:<번호>` · `project:<번호>`, 10c-5). 재생은 차례마다 같은 말의 녹취 차례를 찾는다 */
    readonly channel?: string;
    readonly startedAt: number;
    readonly events: Array<TimedEvent>;
    readonly listeners: Set<Listener>;
    readonly pending: Map<string, (decision: Decision) => void>;
    /** 사람의 답을 기다리는 객관식 물음. 건너뛰면 `undefined` 로 푼다 */
    readonly questions: Map<string, (answers: Answers | undefined) => void>;
    /** 장부에 덧붙이는 사슬. 테스트와 지우기가 이것을 기다린다 */
    persisted: Promise<void>;
    readonly persist: (entry: RecordingEntry) => void;
    readonly record?: (entry: RecordingEntry) => void;
    readonly queue: Array<QueuedItem>;
    /** 도는 차례와 대기열이 모두 끝나길 기다리는 쪽. 서버리스 함수가 차례가 끝날 때까지 살아 있으려고 쓴다(`whenIdle`) */
    readonly idleWaiters: Array<() => void>;
    turn?: TurnHandle;
}

const holder = globalThis as typeof globalThis & { osPlaygroundSessions?: Map<string, LiveSession> };

export const live = (): Map<string, LiveSession> =>
{
    holder.osPlaygroundSessions ??= new Map();

    return holder.osPlaygroundSessions;
};

/** 테스트가 서버의 재시작을 흉내 낸다. 메모리의 세션을 모두 잊는다(장부는 남는다) */
export const forgetSessions = (): void => live().clear();

/** 이 세션의 사건이 장부에 다 덧붙을 때까지 기다린다 */
export const flushSession = async (id: string): Promise<void> => live().get(id)?.persisted;

/** 장부에 사건을 차례대로 덧붙이는 함수를 만든다. 만든 함수는 `session.persisted` 사슬을 늘린다 */
export const persister = (config: KernelConfig, id: string, chain: () => LiveSession | undefined) => (entry: RecordingEntry): void =>
{
    const session = chain();

    if (session === undefined)
    {
        return;
    }

    const firstStart = entry.event.kind === "session.started" && session.events.filter((timed) => timed.event.kind === "session.started").length === 1;

    // ⚠ 앱의 웹훅은 장부에 덧붙은 뒤에 보낸다. 웹훅을 받은 앱이 바로 읽기 API 를 불러도 그 사건까지 읽는다
    session.persisted = session.persisted
        .then(() => config.store.appendEvent(id, entry, new Date().toISOString()))
        .then(() => notifyApps(config, id, entry.event, firstStart))
        .catch((error: unknown) => console.error(`[kernel] 사건을 장부에 쓰지 못했어요(${id})`, error));
};

export const sdkVersion = (root: string): string =>
{
    const manifest: unknown = JSON.parse(readFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), "utf8"));

    return typeof manifest === "object" && manifest !== null && "version" in manifest && typeof manifest.version === "string" ? manifest.version : "unknown";
};

/**
 * 세션의 작업 폴더. 배포의 세션은 그 자리의 작업 폴더에서(`seats.ts`), 배포 없는 세션은 세션마다 펼친 임시 폴더에서 일한다.
 * 자리는 세션을 열 때 머리에 적은 `seat` 이고, 없으면 그 세션의 자리에서 다시 정한다.
 */
export const placesOf = async (config: KernelConfig, record: Pick<SessionRecord, "id" | "instanceId"> & SeatSource): Promise<Places> =>
{
    if (record.instanceId === undefined)
    {
        return { cwd: workspacePath(record.id), root: config.root };
    }

    const seat = seatPlaces(record.header.seat ?? seatKey(record.id, record.instanceId, await seatOf(record, config)));

    return { cwd: seat?.work ?? workspacePath(record.id), root: config.root };
};

/**
 * 사건을 낸다. 메모리에 쌓고 장부에 덧붙이고 녹취에 적고 구독자에게 넘긴다.
 *
 * ⚠ `recorded` 가 `false` 면 녹취 파일에는 적지 않는다. 차례 밖에서 덧붙는 사건(스레드가 끝났다는 알림, 10c-5)이 쓴다. 녹취에 적으면 재생이
 *    그 알림을 녹취의 것으로 한 번 더 낸다.
 */
export const emitter = (session: LiveSession, recorded = true) => (event: SessionEvent, raw?: unknown): void =>
{
    const timed: TimedEvent = { at: Date.now() - session.startedAt, event };
    const entry: RecordingEntry = { kind: "event", at: timed.at, event, ...(raw === undefined ? {} : { raw }) };

    session.events.push(timed);
    session.persist(entry);

    if (recorded)
    {
        session.record?.(entry);
    }

    for (const listener of session.listeners)
    {
        listener(timed, session.events.length - 1);
    }
};

/**
 * 차례 하나의 실행 문맥.
 *
 * ⚠ **멈추면 기다리던 승인을 거부로 풀어 준다.** 풀지 않으면 SDK 와 재생이 사람의 답을 영영 기다린다.
 */
export const contextOf = (session: LiveSession, prompt: string, signal: AbortSignal): RunContext => ({
    prompt,
    cwd: session.places.cwd,
    emit: emitter(session),
    ask: (requestId) => new Promise((resolve) =>
    {
        session.pending.set(requestId, resolve);
        signal.addEventListener("abort", () =>
        {
            if (session.pending.delete(requestId))
            {
                resolve("deny");
            }
        }, { once: true });
    }),
    askQuestion: (requestId) => new Promise((resolve) =>
    {
        session.questions.set(requestId, resolve);
        signal.addEventListener("abort", () =>
        {
            if (session.questions.delete(requestId))
            {
                resolve(undefined);
            }
        }, { once: true });
    }),
    signal,
});

/**
 * 메모리에서 도는 세션을 번호로 찾는다. 부르는 조직의 세션이 아니거나 부르는 쪽이 볼 수 없는 세션이면 없는 것으로 답한다.
 *
 * ⚠ **메모리의 세션은 조직을 가리지 않고 번호 하나로 모여 있다.** 번호로 메모리를 찾는 자리는 모두 이 함수를 지난다. `live().get` 을
 *    바로 부르면 다른 조직의 세션이나 남의 DM 을 멈추거나 승인할 수 있다.
 * ⚠ 보는 판정은 조직의 명부가 있어야 해서 기다린다(12b). 명부는 부를 때마다 장부에서 읽는다.
 */
export const liveIn = async (config: KernelConfig, id: string): Promise<LiveSession | undefined> =>
{
    const found = live().get(id);

    return found?.tenantId === config.tenantId && await seesSeat(found.seat, config) ? found : undefined;
};

/** 세션마다 이어 읽는 중인 읽기. 둘이 함께 읽어 같은 사건을 두 번 넣지 않게 한다 */
const catchingUp = new WeakMap<LiveSession, Promise<void>>();

/** 다른 인스턴스가 장부에 덧붙인 사건을 이어 읽는 사이. 창의 흐름(SSE)이 이만큼 늦게 받는다 */
export const TAIL_MS = 1000;

/**
 * 다른 인스턴스가 장부에 덧붙인 사건을 메모리의 세션에 이어 붙이고 구독자에게 넘긴다(2026-11-07). 차례를 돌린 인스턴스와 창의 흐름을 받는
 * 인스턴스가 다를 수 있어서다(Workflow SDK 의 단계).
 *
 * ⚠ 이 인스턴스가 차례를 돌리는 동안(차례 · 대기열)은 읽지 않는다. 사건은 이 인스턴스가 내고 있고, 장부에는 아직 덧붙는 중이다.
 * ⚠ 이어 붙인 사건은 장부에서 온 것이라 다시 덧붙이지 않는다. 읽는 사이에 사건이 늘었으면 이번 것은 버리고 다음에 다시 읽는다.
 */
export const catchUp = (session: LiveSession, config: KernelConfig): Promise<void> =>
{
    const running = catchingUp.get(session);

    if (running !== undefined)
    {
        return running;
    }

    const reading = (async (): Promise<void> =>
    {
        if (session.turn !== undefined || session.queue.length > 0)
        {
            return;
        }

        await session.persisted;

        const from = session.events.length;
        const fresh = await config.store.readEvents(session.id, from);

        if (session.turn !== undefined || session.events.length !== from)
        {
            return;
        }

        for (const entry of fresh)
        {
            const timed: TimedEvent = { at: entry.at, event: entry.event };

            session.events.push(timed);
            session.listeners.forEach((listener) => listener(timed, session.events.length - 1));
        }
    })().finally(() => catchingUp.delete(session));

    catchingUp.set(session, reading);

    return reading;
};

/** 메모리에 있으면 그것을(다른 인스턴스가 덧붙인 사건을 이어 읽고), 없으면 장부에서 다시 세운다. 이 테넌트의 세션이 아니면 없는 것으로 답한다 */
export const loadSession = async (id: string, config: KernelConfig): Promise<LiveSession | undefined> =>
{
    if (live().has(id))
    {
        const found = await liveIn(config, id);

        if (found !== undefined)
        {
            await catchUp(found, config);
        }

        return found;
    }

    const record = await config.store.getSession(config.tenantId, id);
    const seat = record === undefined ? undefined : await seatOf(record, config);

    if (record === undefined || seat === undefined || !await seesSeat(seat, config))
    {
        return undefined;
    }

    const [entries, places, instance] = await Promise.all([config.store.readEvents(id), placesOf(config, record), bindingOf(config, record)]);
    // ⚠ 기다리는 동안 다른 요청이 먼저 세웠으면 그것을 쓴다. 둘을 세우면 사건이 두 갈래로 흐른다
    if (live().has(id))
    {
        return liveIn(config, id);
    }

    const session: LiveSession = {
        id,
        tenantId: config.tenantId,
        seat,
        mode: record.header.mode ?? config.mode,
        prompt: record.header.prompt,
        places,
        home: record.instanceId !== undefined,
        ...(instance === undefined ? {} : { instance }),
        ...(record.header.channel === undefined ? {} : { channel: record.header.channel.key }),
        startedAt: Date.parse(record.header.recordedAt),
        events: entries.map((entry) => ({ at: entry.at, event: entry.event })),
        listeners: new Set(),
        pending: new Map(),
        questions: new Map(),
        persisted: Promise.resolve(),
        persist: persister(config, id, () => live().get(id)),
        queue: [],
        idleWaiters: [],
    };

    live().set(id, session);

    return session;
};

/**
 * 사건을 구독한다. `from` 번째부터 쌓인 사건을 먼저 넘기고 그다음부터 새 사건을 넘긴다. 돌려준 함수로 구독을 끊는다.
 * 세션이 없으면 `undefined` 다.
 *
 * ⚠ 차례가 끝나도(`session.finished`) 구독은 이어진다. 사람이 이어 말하면 그 차례의 사건이 같은 구독으로 온다.
 * ⚠ 구독하는 동안 `TAIL_MS` 마다 장부를 이어 읽는다(`catchUp`). 다른 인스턴스가 돌린 차례의 사건도 같은 구독으로 온다.
 */
export const subscribe = async (id: string, from: number, listener: Listener, config: KernelConfig): Promise<(() => void) | undefined> =>
{
    const session = await loadSession(id, config);

    if (session === undefined)
    {
        return undefined;
    }

    session.events.slice(from).forEach((timed, offset) => listener(timed, from + offset));
    session.listeners.add(listener);

    const tail = setInterval(() =>
    {
        catchUp(session, config).catch((error: unknown) => console.error(`[kernel] 장부의 사건을 이어 읽지 못했어요(${id})`, error));
    }, TAIL_MS);

    // ⚠ 이어 읽기 때문에 프로세스가 끝나지 못하는 일은 없게 한다
    tail.unref();

    return () =>
    {
        clearInterval(tail);
        session.listeners.delete(listener);
    };
};

/**
 * 그 승인 물음이 선 차례를 시작한 사람. 물음 앞의 마지막 사람의 말을 한 사람(`speakerOf`)이다: 창에서 보낸 이, 코디네이터의 채널 세션이면
 * 채널에 그 말을 남긴 사람(`inbound.person`). 사람 없이 시작한 차례(전한 말 · 스레드 끝 알림 · 일정 · 웹훅)면 `undefined` 다
 */
export const starterOf = (events: ReadonlyArray<TimedEvent>, requestId: string): string | undefined =>
{
    const asked = events.findIndex((timed) => (timed.event.kind === "permission.asked" || timed.event.kind === "question.asked") && timed.event.requestId === requestId);
    const opening = events.slice(0, asked < 0 ? events.length : asked).map((timed) => timed.event).reverse().find((event) => event.kind === "user.said");

    return opening?.kind === "user.said" ? speakerOf(opening)?.userId : undefined;
};

/**
 * 그 승인 물음에 답할 사람. DM 에서 더 넓은 자리에 쓰는 물음(`widening`)은 DM 을 연 사람이고(2026-11-06), 나머지는 그 차례를 시작한 사람이다.
 *
 * ⚠ 넓히는 물음은 DM 을 연 사람의 자격으로 셈한 것이라 그 사람만 허락한다. 사람 없이 시작한 차례여도, 남의 DM 을 보는 소유자여도 답하지 못한다.
 */
export const approverOf = (events: ReadonlyArray<TimedEvent>, requestId: string, openedBy: string | undefined): string | undefined =>
{
    const asked = events.find((timed) => timed.event.kind === "permission.asked" && timed.event.requestId === requestId)?.event;

    return asked?.kind === "permission.asked" && asked.widening !== undefined && openedBy !== undefined ? openedBy : starterOf(events, requestId);
};

/**
 * 승인의 답. 넘겼으면 `answered`, 기다리는 물음이 없거나 부르는 쪽이 볼 수 없는 세션이면 `missing`, 그 차례를 시작한 사람이 아니면
 * `not-starter` 다(12b, 도메인의 `canApprove`). 공유 스레드에서 남이 시작한 차례는 기다리는 중으로만 보인다.
 */
export type Answered = "answered" | "missing" | "not-starter";

export const answer = async (id: string, requestId: string, decision: Decision, config: KernelConfig): Promise<Answered> =>
{
    const session = await liveIn(config, id);
    const resolve = session?.pending.get(requestId);

    if (session === undefined || resolve === undefined)
    {
        return "missing";
    }

    if (!canApprove(config.principal, approverOf(session.events, requestId, session.seat.openedBy)))
    {
        return "not-starter";
    }

    session.pending.delete(requestId);
    resolve(decision);

    return "answered";
};

/**
 * 객관식 물음의 답(2026-11-06). 승인과 같이 그 차례를 시작한 사람만 답한다. `answers` 가 없으면 건너뛴 것이다.
 */
export const answerQuestion = async (id: string, requestId: string, answers: Answers | undefined, config: KernelConfig): Promise<Answered> =>
{
    const session = await liveIn(config, id);
    const resolve = session?.questions.get(requestId);

    if (session === undefined || resolve === undefined)
    {
        return "missing";
    }

    if (!canApprove(config.principal, starterOf(session.events, requestId)))
    {
        return "not-starter";
    }

    session.questions.delete(requestId);
    resolve(answers);

    return "answered";
};
