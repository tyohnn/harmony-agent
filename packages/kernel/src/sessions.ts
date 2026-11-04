import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { splitTurns, type Decision, type Places, type RecordingEntry, type SessionEvent, type TimedEvent } from "@os-playground/session";

import { readConfig, type KernelConfig, type KernelMode } from "./config";
import { hasLog, listLogs, openLog, readLog, type SessionSummary } from "./logs";
import { runReal } from "./real";
import { findRecording, openRecorder } from "./recordings";
import { runReplay } from "./replay";
import type { RunContext } from "./run";
import { prepareWorkspace, workspacePath } from "./workspace";

/**
 * 세션의 장부. 창의 라우트 핸들러가 세션을 열고, 이어 말하고, 사건을 구독하고, 승인의 답을 넘기는 자리다.
 *
 * ⚠ **도는 세션은 프로세스의 메모리에, 지난 사건은 세션 기록(`logs.ts`)에 둔다.** 서버가 다시 뜨면 메모리는 비고, 세션을 처음
 *    찾을 때 기록에서 다시 세운다. 그래서 지난 세션도 열어 보고 이어 말할 수 있다.
 * ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 도는 세션을 잃지 않는다.
 * ⚠ **한 세션에 차례는 하나씩만 돈다.** 도는 동안 이어 말하면 `busy` 로 답한다.
 * ⚠ 실물 세션의 녹취(`recordings/`)는 이 프로세스에서 연 세션만 적는다. 서버가 다시 뜬 뒤 이어 간 차례는 세션 기록에만 남는다.
 */
type Listener = (timed: TimedEvent, index: number) => void;

interface LiveSession
{
    readonly id: string;
    readonly mode: KernelMode;
    readonly prompt: string;
    readonly places: Places;
    readonly startedAt: number;
    readonly events: Array<TimedEvent>;
    readonly listeners: Set<Listener>;
    readonly pending: Map<string, (decision: Decision) => void>;
    readonly abort: AbortController;
    readonly log: (entry: RecordingEntry) => void;
    readonly record?: (entry: RecordingEntry) => void;
    busy: boolean;
}

const holder = globalThis as typeof globalThis & { osPlaygroundSessions?: Map<string, LiveSession> };

const store = (): Map<string, LiveSession> =>
{
    holder.osPlaygroundSessions ??= new Map();

    return holder.osPlaygroundSessions;
};

/** 테스트가 서버의 재시작을 흉내 낸다. 메모리의 세션을 모두 잊는다 */
export const forgetSessions = (): void => store().clear();

const sdkVersion = (root: string): string =>
{
    const manifest: unknown = JSON.parse(readFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), "utf8"));

    return typeof manifest === "object" && manifest !== null && "version" in manifest && typeof manifest.version === "string" ? manifest.version : "unknown";
};

const placesOf = (config: KernelConfig, id: string): Places => ({ cwd: workspacePath(id), root: config.root });

const emitter = (session: LiveSession) => (event: SessionEvent, raw?: unknown): void =>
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

const contextOf = (session: LiveSession, prompt: string): RunContext => ({
    prompt,
    cwd: session.places.cwd,
    emit: emitter(session),
    ask: (requestId) => new Promise((resolve) => session.pending.set(requestId, resolve)),
    signal: session.abort.signal,
});

/** 이 세션에서 SDK 가 마지막으로 알려 준 세션 번호. 실물 세션을 이어 갈 때 `resume` 에 준다 */
const sdkSessionOf = (session: LiveSession): string | undefined =>
    session.events.map((timed) => timed.event).reduce<string | undefined>((found, event) => (event.kind === "session.started" ? event.sessionId : found), undefined);

const replayTurn = async (session: LiveSession, config: KernelConfig, context: RunContext, index: number): Promise<void> =>
{
    const recording = findRecording(session.prompt, session.places);

    if (recording === undefined)
    {
        context.emit({ kind: "session.failed", message: "이 말의 녹취가 없어요. 실물 모드(KERNEL_MODE=real)로 한 번 돌려 녹취를 남겨 주세요." });

        return;
    }

    const turn = splitTurns(recording)[index];

    if (turn === undefined || turn.said.trim() !== context.prompt.trim())
    {
        context.emit({ kind: "session.failed", message: turn === undefined ? "녹취가 여기서 끝나요. 이어 말한 차례는 실물 모드로 녹취를 남겨 주세요." : `녹취와 다른 말이에요. 녹취의 이번 차례는 「${turn.said}」예요.` });

        return;
    }

    await runReplay(context, turn.entries, config.replaySpeed);
};

/** 사람의 말 하나로 차례를 돌린다. 실물이면 SDK 를, 재생이면 녹취의 그 차례를 돌린다 */
const runTurn = (session: LiveSession, config: KernelConfig, prompt: string): void =>
{
    const context = contextOf(session, prompt);
    const index = session.events.filter((timed) => timed.event.kind === "user.said").length;

    session.busy = true;
    context.emit({ kind: "user.said", text: prompt });

    const run = async (): Promise<void> =>
    {
        if (session.mode === "replay")
        {
            await replayTurn(session, config, context, index);

            return;
        }

        if (config.route === "none")
        {
            context.emit({ kind: "session.failed", message: "실물 세션을 열 열쇠가 없어요. ANTHROPIC_API_KEY 나 AI_GATEWAY_API_KEY 를 넣어 주세요." });

            return;
        }

        prepareWorkspace(config.root, session.id);
        await runReal(context, config, sdkSessionOf(session));
    };

    void run()
        .catch((error: unknown) => context.emit({ kind: "session.failed", message: error instanceof Error ? error.message : String(error) }))
        .finally(() =>
        {
            session.busy = false;
        });
};

export interface StartedSession
{
    readonly id: string;
    readonly mode: KernelMode;
}

export const startSession = (prompt: string, config: KernelConfig = readConfig()): StartedSession =>
{
    const id = randomUUID();
    const places = { cwd: prepareWorkspace(config.root, id), root: config.root };
    const now = new Date();
    const header = { kind: "header", version: 1, prompt, model: config.model, recordedAt: now.toISOString(), sdkVersion: sdkVersion(config.root) } as const;
    const session: LiveSession = {
        id,
        mode: config.mode,
        prompt,
        places,
        startedAt: now.getTime(),
        events: [],
        listeners: new Set(),
        pending: new Map(),
        abort: new AbortController(),
        log: openLog(places, id, { ...header, mode: config.mode }),
        ...(config.mode === "real" ? { record: openRecorder(header, places, now) } : {}),
        busy: false,
    };

    store().set(id, session);
    runTurn(session, config, prompt);

    return { id, mode: config.mode };
};

/** 메모리에 있으면 그것을, 없으면 세션 기록에서 다시 세운다 */
const loadSession = (id: string, config: KernelConfig): LiveSession | undefined =>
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
        abort: new AbortController(),
        log: openLog(places, id, recording.header),
        busy: false,
    };

    store().set(id, session);

    return session;
};

export const hasSession = (id: string, config: KernelConfig = readConfig()): boolean => loadSession(id, config) !== undefined;

export type SendResult = "sent" | "busy" | "missing";

/** 세션에 이어 말한다. 도는 차례가 있으면 `busy` 다 */
export const sendMessage = (id: string, text: string, config: KernelConfig = readConfig()): SendResult =>
{
    const session = loadSession(id, config);

    if (session === undefined)
    {
        return "missing";
    }

    if (session.busy)
    {
        return "busy";
    }

    runTurn(session, config, text);

    return "sent";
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

export const listSessions = (config: KernelConfig = readConfig()): ReadonlyArray<SessionSummary> =>
    listLogs(config.root, (id) => placesOf(config, id));
