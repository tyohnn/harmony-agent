import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { isTerminal, type Decision, type SessionEvent, type TimedEvent } from "@os-playground/session";

import { readConfig, type KernelConfig, type KernelMode } from "./config";
import { runReal } from "./real";
import { findRecording, openRecorder } from "./recordings";
import { runReplay } from "./replay";
import type { RunContext } from "./run";
import { prepareWorkspace } from "./workspace";

/**
 * 도는 세션의 장부. 창의 라우트 핸들러가 세션을 열고, 사건을 구독하고, 승인의 답을 넘기는 자리다.
 *
 * ⚠ **프로세스 하나의 메모리에 둔다.** 0~3단계의 창은 한 사람이 자기 컴퓨터에서 띄우는 서버 하나다. 서버가 다시 뜨면 도는
 *    세션은 사라지고, 지난 대화는 SDK 의 세션 기록(2단계)과 DB(4단계)가 맡는다.
 * ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 도는 세션을 잃지 않는다.
 */
type Listener = (timed: TimedEvent, index: number) => void;

interface LiveSession
{
    readonly id: string;
    readonly mode: KernelMode;
    readonly prompt: string;
    readonly startedAt: number;
    readonly events: Array<TimedEvent>;
    readonly listeners: Set<Listener>;
    readonly pending: Map<string, (decision: Decision) => void>;
    readonly abort: AbortController;
}

const holder = globalThis as typeof globalThis & { osPlaygroundSessions?: Map<string, LiveSession> };

const store = (): Map<string, LiveSession> =>
{
    holder.osPlaygroundSessions ??= new Map();

    return holder.osPlaygroundSessions;
};

const sdkVersion = (root: string): string =>
{
    const manifest: unknown = JSON.parse(readFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), "utf8"));

    return typeof manifest === "object" && manifest !== null && "version" in manifest && typeof manifest.version === "string" ? manifest.version : "unknown";
};

export interface StartedSession
{
    readonly id: string;
    readonly mode: KernelMode;
}

export const startSession = (prompt: string, config: KernelConfig = readConfig()): StartedSession =>
{
    const id = randomUUID();
    const cwd = prepareWorkspace(config.root, id);
    const session: LiveSession = {
        id,
        mode: config.mode,
        prompt,
        startedAt: Date.now(),
        events: [],
        listeners: new Set(),
        pending: new Map(),
        abort: new AbortController(),
    };
    const places = { cwd, root: config.root };
    const record = config.mode === "real"
        ? openRecorder({ kind: "header", version: 1, prompt, model: config.model, recordedAt: new Date().toISOString(), sdkVersion: sdkVersion(config.root) }, places, new Date())
        : undefined;

    const emit = (event: SessionEvent, raw?: unknown): void =>
    {
        const timed: TimedEvent = { at: Date.now() - session.startedAt, event };

        session.events.push(timed);
        record?.({ kind: "event", at: timed.at, event, ...(raw === undefined ? {} : { raw }) });

        for (const listener of session.listeners)
        {
            listener(timed, session.events.length - 1);
        }
    };

    const context: RunContext = {
        prompt,
        cwd,
        emit,
        ask: (requestId) => new Promise((resolve) => session.pending.set(requestId, resolve)),
        signal: session.abort.signal,
    };

    store().set(id, session);
    emit({ kind: "user.said", text: prompt });

    const run = async (): Promise<void> =>
    {
        if (config.mode === "real")
        {
            if (config.route === "none")
            {
                emit({ kind: "session.failed", message: "실물 세션을 열 열쇠가 없어요. ANTHROPIC_API_KEY 나 AI_GATEWAY_API_KEY 를 넣어 주세요." });

                return;
            }

            await runReal(context, config);

            return;
        }

        const recording = findRecording(prompt, places);

        if (recording === undefined)
        {
            emit({ kind: "session.failed", message: "이 말의 녹취가 없어요. 실물 모드(KERNEL_MODE=real)로 한 번 돌려 녹취를 남겨 주세요." });

            return;
        }

        await runReplay(context, recording, config.replaySpeed);
    };

    void run().catch((error: unknown) => emit({ kind: "session.failed", message: error instanceof Error ? error.message : String(error) }));

    return { id, mode: config.mode };
};

export const hasSession = (id: string): boolean => store().has(id);

/**
 * 사건을 구독한다. `from` 번째부터 쌓인 사건을 먼저 넘기고 그다음부터 새 사건을 넘긴다. 돌려준 함수로 구독을 끊는다.
 * 세션이 이미 끝났으면 쌓인 사건만 넘기고 바로 끊는다.
 */
export const subscribe = (id: string, from: number, listener: Listener): (() => void) =>
{
    const session = store().get(id);

    if (session === undefined)
    {
        return () => undefined;
    }

    session.events.slice(from).forEach((timed, offset) => listener(timed, from + offset));
    session.listeners.add(listener);

    return () => session.listeners.delete(listener);
};

export const isFinished = (id: string): boolean =>
{
    const last = store().get(id)?.events.at(-1);

    return last !== undefined && isTerminal(last.event);
};

/** 승인의 답을 넘긴다. 기다리는 물음이 없으면 `false` */
export const answer = (id: string, requestId: string, decision: Decision): boolean =>
{
    const resolve = store().get(id)?.pending.get(requestId);

    if (resolve === undefined)
    {
        return false;
    }

    store().get(id)?.pending.delete(requestId);
    resolve(decision);

    return true;
};
