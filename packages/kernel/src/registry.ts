import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Attachment, Decision, Places, RecordingEntry, SessionEvent, TimedEvent, TurnOptions } from "@os-playground/session";

import { readConfig, type KernelConfig, type KernelMode } from "./config";
import { hasLog, openLog, readLog } from "./logs";
import type { RunContext } from "./run";
import { workspacePath } from "./workspace";

/**
 * 세션의 장부. 도는 세션은 프로세스의 메모리에, 지난 사건은 세션 기록(`logs.ts`)에 둔다.
 *
 * ⚠ 서버가 다시 뜨면 메모리는 비고, 세션을 처음 찾을 때 기록에서 다시 세운다. 그래서 지난 세션도 열어 보고 이어 말할 수 있다.
 * ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 도는 세션을 잃지 않는다.
 * ⚠ 실물 세션의 녹취(`recordings/`)는 이 프로세스에서 연 세션만 적는다. 서버가 다시 뜬 뒤 이어 간 차례는 세션 기록에만 남는다.
 */
export type Listener = (timed: TimedEvent, index: number) => void;

/** 보낼 준비가 된 말. 첨부는 이미 작업 폴더에 두었다 */
export interface PreparedMessage
{
    readonly text: string;
    readonly options?: TurnOptions;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly excerpts: ReadonlyArray<string>;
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
}

export interface LiveSession
{
    readonly id: string;
    readonly mode: KernelMode;
    readonly prompt: string;
    readonly places: Places;
    readonly startedAt: number;
    readonly events: Array<TimedEvent>;
    readonly listeners: Set<Listener>;
    readonly pending: Map<string, (decision: Decision) => void>;
    readonly log: (entry: RecordingEntry) => void;
    readonly record?: (entry: RecordingEntry) => void;
    readonly queue: Array<QueuedItem>;
    turn?: TurnHandle;
}

const holder = globalThis as typeof globalThis & { osPlaygroundSessions?: Map<string, LiveSession> };

export const store = (): Map<string, LiveSession> =>
{
    holder.osPlaygroundSessions ??= new Map();

    return holder.osPlaygroundSessions;
};

/** 테스트가 서버의 재시작을 흉내 낸다. 메모리의 세션을 모두 잊는다 */
export const forgetSessions = (): void => store().clear();

export const sdkVersion = (root: string): string =>
{
    const manifest: unknown = JSON.parse(readFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), "utf8"));

    return typeof manifest === "object" && manifest !== null && "version" in manifest && typeof manifest.version === "string" ? manifest.version : "unknown";
};

export const placesOf = (config: KernelConfig, id: string): Places => ({ cwd: workspacePath(id), root: config.root });

export const emitter = (session: LiveSession) => (event: SessionEvent, raw?: unknown): void =>
{
    const timed: TimedEvent = { at: Date.now() - session.startedAt, event };
    const entry: RecordingEntry = { kind: "event", at: timed.at, event, ...(raw === undefined ? {} : { raw }) };

    session.events.push(timed);
    session.log(entry);
    session.record?.(entry);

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
    signal,
});

/** 메모리에 있으면 그것을, 없으면 세션 기록에서 다시 세운다 */
export const loadSession = (id: string, config: KernelConfig): LiveSession | undefined =>
{
    const live = store().get(id);

    if (live !== undefined || !hasLog(config.root, id))
    {
        return live;
    }

    const places = placesOf(config, id);
    const recording = readLog(places, id);

    if (recording === undefined)
    {
        return undefined;
    }

    const session: LiveSession = {
        id,
        mode: recording.header.mode ?? config.mode,
        prompt: recording.header.prompt,
        places,
        startedAt: Date.parse(recording.header.recordedAt),
        events: recording.entries.map((entry) => ({ at: entry.at, event: entry.event })),
        listeners: new Set(),
        pending: new Map(),
        log: openLog(places, id, recording.header),
        queue: [],
    };

    store().set(id, session);

    return session;
};

/**
 * 사건을 구독한다. `from` 번째부터 쌓인 사건을 먼저 넘기고 그다음부터 새 사건을 넘긴다. 돌려준 함수로 구독을 끊는다.
 *
 * ⚠ 차례가 끝나도(`session.finished`) 구독은 이어진다. 사람이 이어 말하면 그 차례의 사건이 같은 구독으로 온다.
 */
export const subscribe = (id: string, from: number, listener: Listener, config: KernelConfig = readConfig()): (() => void) =>
{
    const session = loadSession(id, config);

    if (session === undefined)
    {
        return () => undefined;
    }

    session.events.slice(from).forEach((timed, offset) => listener(timed, from + offset));
    session.listeners.add(listener);

    return () => session.listeners.delete(listener);
};

/** 승인의 답을 넘긴다. 기다리는 물음이 없으면 `false` */
export const answer = (id: string, requestId: string, decision: Decision): boolean =>
{
    const session = store().get(id);
    const resolve = session?.pending.get(requestId);

    if (session === undefined || resolve === undefined)
    {
        return false;
    }

    session.pending.delete(requestId);
    resolve(decision);

    return true;
};
