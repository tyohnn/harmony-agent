import { readFileSync } from "node:fs";
import { join } from "node:path";

import { canSeeSession, type AgentConfig, type Instance, type MemoryStore, type SessionRecord } from "@os-playground/agents";
import type { Attachment, Decision, Places, RecordingEntry, Relay, SessionEvent, TimedEvent, TurnOptions } from "@os-playground/session";

import { type KernelConfig, type KernelMode } from "./config";
import type { RunContext } from "./run";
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
    readonly memory?: MemoryStore;
}

/** 세션이 묶인 인스턴스와 그 세션이 고정한 정의의 버전을 장부에서 읽는다 */
export const bindingOf = async (config: KernelConfig, record: Pick<SessionRecord, "instanceId" | "agentId" | "agentVersion">): Promise<InstanceBinding | undefined> =>
{
    const instance = record.instanceId === undefined ? undefined : await config.store.getInstance(config.tenantId, record.instanceId);

    if (instance === undefined)
    {
        return undefined;
    }

    const [version, memory] = await Promise.all([
        record.agentVersion === undefined ? undefined : config.store.getAgentVersion(config.tenantId, record.agentId ?? instance.agentId, record.agentVersion),
        config.store.getMemoryStore(config.tenantId, instance.memoryStoreId),
    ]);

    return { record: instance, ...(version === undefined ? {} : { definition: version.config }), ...(memory === undefined ? {} : { memory }) };
};

export interface LiveSession
{
    readonly id: string;
    /** 세션이 선 조직. 메모리의 세션을 번호로 찾을 때 부르는 조직과 견준다(`liveIn`) */
    readonly tenantId: string;
    /** 누가 이 세션을 볼 수 있는지 판정할 칸(`canSeeSession`). 장부의 행에서 옮긴다 */
    readonly scope: SessionScope;
    readonly mode: KernelMode;
    readonly prompt: string;
    readonly places: Places;
    /** 인스턴스의 홈 폴더에서 일하는지. 홈 폴더는 세션마다 새로 펼치지 않는다 */
    readonly home?: boolean;
    /** 인스턴스로 연 세션의 인스턴스 · 고정한 정의의 버전 · 메모리 저장소 */
    readonly instance?: InstanceBinding;
    readonly startedAt: number;
    readonly events: Array<TimedEvent>;
    readonly listeners: Set<Listener>;
    readonly pending: Map<string, (decision: Decision) => void>;
    /** 장부에 덧붙이는 사슬. 테스트와 지우기가 이것을 기다린다 */
    persisted: Promise<void>;
    readonly persist: (entry: RecordingEntry) => void;
    readonly record?: (entry: RecordingEntry) => void;
    readonly queue: Array<QueuedItem>;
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

/** 세션의 작업 폴더. 인스턴스로 연 세션은 그 인스턴스의 홈 폴더에서, 아니면 세션마다 펼친 임시 폴더에서 일한다 */
export const placesOf = async (config: KernelConfig, record: Pick<SessionRecord, "id" | "instanceId">): Promise<Places> =>
{
    const instance = record.instanceId === undefined ? undefined : await config.store.getInstance(config.tenantId, record.instanceId);

    return { cwd: instance?.home ?? workspacePath(record.id), root: config.root };
};

export const emitter = (session: LiveSession) => (event: SessionEvent, raw?: unknown): void =>
{
    const timed: TimedEvent = { at: Date.now() - session.startedAt, event };
    const entry: RecordingEntry = { kind: "event", at: timed.at, event, ...(raw === undefined ? {} : { raw }) };

    session.events.push(timed);
    session.persist(entry);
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

/**
 * 메모리에서 도는 세션을 번호로 찾는다. 부르는 조직의 세션이 아니면 없는 것으로 답한다.
 *
 * ⚠ **메모리의 세션은 조직을 가리지 않고 번호 하나로 모여 있다.** 번호로 메모리를 찾는 자리는 모두 이 함수를 지난다. `live().get` 을
 *    바로 부르면 다른 조직의 세션을 멈추거나 승인할 수 있다.
 */
export const liveIn = (config: Pick<KernelConfig, "tenantId" | "principal">, id: string): LiveSession | undefined =>
{
    const found = live().get(id);

    return found?.tenantId === config.tenantId && canSeeSession(config.principal, found.scope) ? found : undefined;
};

export type SessionScope = Pick<SessionRecord, "openedBy" | "threadId" | "projectId" | "instanceId">;

/** 장부의 행에서 보기 판정의 칸만 옮긴다 */
export const scopeOf = (record: SessionScope): SessionScope => ({
    ...(record.openedBy === undefined ? {} : { openedBy: record.openedBy }),
    ...(record.threadId === undefined ? {} : { threadId: record.threadId }),
    ...(record.projectId === undefined ? {} : { projectId: record.projectId }),
    ...(record.instanceId === undefined ? {} : { instanceId: record.instanceId }),
});

/** 메모리에 있으면 그것을, 없으면 장부에서 다시 세운다. 이 테넌트의 세션이 아니면 없는 것으로 답한다 */
export const loadSession = async (id: string, config: KernelConfig): Promise<LiveSession | undefined> =>
{
    if (live().has(id))
    {
        return liveIn(config, id);
    }

    const record = await config.store.getSession(config.tenantId, id);

    if (record === undefined || !canSeeSession(config.principal, record))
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
        scope: scopeOf(record),
        mode: record.header.mode ?? config.mode,
        prompt: record.header.prompt,
        places,
        home: record.instanceId !== undefined,
        ...(instance === undefined ? {} : { instance }),
        startedAt: Date.parse(record.header.recordedAt),
        events: entries.map((entry) => ({ at: entry.at, event: entry.event })),
        listeners: new Set(),
        pending: new Map(),
        persisted: Promise.resolve(),
        persist: persister(config, id, () => live().get(id)),
        queue: [],
    };

    live().set(id, session);

    return session;
};

/**
 * 사건을 구독한다. `from` 번째부터 쌓인 사건을 먼저 넘기고 그다음부터 새 사건을 넘긴다. 돌려준 함수로 구독을 끊는다.
 * 세션이 없으면 `undefined` 다.
 *
 * ⚠ 차례가 끝나도(`session.finished`) 구독은 이어진다. 사람이 이어 말하면 그 차례의 사건이 같은 구독으로 온다.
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

    return () => session.listeners.delete(listener);
};

/** 승인의 답을 넘긴다. 기다리는 물음이 없거나 부르는 조직의 세션이 아니면 `false` */
export const answer = (id: string, requestId: string, decision: Decision, config: KernelConfig): boolean =>
{
    const session = liveIn(config, id);
    const resolve = session?.pending.get(requestId);

    if (session === undefined || resolve === undefined)
    {
        return false;
    }

    session.pending.delete(requestId);
    resolve(decision);

    return true;
};
