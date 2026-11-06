import { randomUUID } from "node:crypto";

import { audienceOf } from "@os-playground/agents";
import { fold, splitTurns, type Relay, type TurnOptions } from "@os-playground/session";

import { seatOf } from "./access";
import { skillPlugins } from "./app-bundles";
import { appTurn } from "./app-turn";
import { listApps } from "./apps";
import { saveAttachments, type Upload } from "./attachments";
import { workspaceChanges } from "./changes";
import { startComputer } from "./computers";
import { ensureTenant, personOf, type KernelConfig, type KernelMode } from "./config";
import { definitionOptions } from "./instances";
import { pullMemory, pushMemory, type MemoryLayout } from "./memory-sync";
import { runReal } from "./real";
import { findRecording, openRecorder } from "./recordings";
import { briefingFor } from "./channel-briefing";
import { recordThreadTurn } from "./channel-wake";
import { bindingOf, contextOf, live, liveIn, loadSession, persister, placesOf, sdkVersion, type LiveSession, type PreparedMessage, type QueuedItem, type TurnHandle } from "./registry";
import { runReplay } from "./replay";
import { sessionSetting, withSessionCredentials } from "./session-spec";
import type { RunContext } from "./run";
import { replayedTools, systemToolNames, systemTurn } from "./system-tools/turn";
import { prepareWorkspace } from "./workspace";

/**
 * 차례. 사람의 말 하나로 SDK 를(실물) 또는 녹취의 그 차례를(재생) 돌린다.
 *
 * ⚠ **한 세션에 차례는 하나씩만 돈다.** 도는 동안 보낸 말은 대기열에 서고, 차례가 끝나면 차례대로 보낸다.
 * ⚠ **「지금 보내기」는 도는 차례를 멈추고 그 말을 바로 보낸다.** 실물 앱은 도는 차례에 말을 끼워 넣는데(SDK 의 흐름 입력),
 *    이 창은 차례마다 SDK 를 새로 여는 구조라 끼워 넣지 못한다. 그 차이는 `docs/findings.md` 에 적었다.
 * ⚠ 멈추면 기다리던 승인을 거부로 풀고, 그 차례가 끝난 뒤 `turn.interrupted` 를 낸다.
 * ⚠ 실물 차례가 끝나면 작업 폴더의 바뀐 파일을 `files.changed` 로 낸다. 재생은 녹취에 적힌 것을 그대로 낸다.
 * ⚠ **인스턴스로 연 세션은 차례 앞뒤로 메모리를 맞춘다.** 앞에서 저장소의 메모리를 홈에 펼치고, 뒤에서 바뀐 파일을 그 세션의
 *    판으로 적은 뒤 `memory.written` 을 낸다(`instances.ts`). 실물 차례에는 고정한 정의의 버전을 SDK 선택으로 옮겨 넘긴다.
 * ⚠ **실물 차례는 설치한 앱의 MCP 서버를 함께 넘긴다**(`app-turn.ts`). 화면이 붙여 둔 문맥은 사람의 말을 내기 전에 모아 그 차례의
 *    모델 입력 앞에 붙인다. 사람의 말(`user.said`)은 그대로라 재생도 같은 말로 차례를 맞춘다.
 * ⚠ **배포가 연 세션의 실물 차례에는 시스템 도구의 `os` 서버를 붙인다**(`system-tools/turn.ts`). 배포 없이 연 세션에는 붙이지 않는다.
 *    재생 차례는 도구를 돌리지 않고, 재생에서도 도는 시스템 도구(`replays`, 받은편지함 보고)만 녹취의 입력으로 처리기를 다시 부른다.
 * ⚠ **세션은 그 세션이 돈 환경을 적는다**(`environments.ts`). 배포가 연 세션은 그 배포의 환경을, 배포 없는 세션은 조직의 기본 환경을 적고,
 *    배포가 연 세션은 그 배포의 컴퓨터를 먼저 세운다(`computers.ts`).
 * ⚠ **채널 스레드의 세션이면 차례마다 브리핑을 짓는다**(`channel-briefing.ts`). 첫 차례는 채널 · 캔버스 · 요약 · 스레드의 지금까지,
 *    다음 차례는 그 뒤 다른 세션에 새로 온 말이다. `channel.briefed` 로 남기고 실물 차례의 모델 입력 맨 앞에 붙인다.
 * ⚠ **에이전트가 전한 말은 꼬리표(`relay`)를 달고 간다**(10c-4). 대기열에 서도 꼬리표가 남아 그 말로 시작한 차례가 사슬을 잇는다.
 * ⚠ **창의 사람이 보낸 말은 보낸 이(`by`)를 단다**(12b). 그 말로 시작한 차례의 승인은 그 사람만 한다(`registry.ts` 의 `answer`).
 */
export interface OutgoingMessage
{
    readonly text: string;
    readonly options?: TurnOptions;
    readonly uploads?: ReadonlyArray<Upload>;
    readonly excerpts?: ReadonlyArray<string>;
    /** 에이전트가 시스템 도구로 전한 말이면 그 꼬리표. 사람의 말에는 없다 */
    readonly relay?: Relay;
}

/** 말을 보낸 사람. 창의 사람이 보낸 말에만 싣고, 에이전트가 전한 말에는 싣지 않는다(그 차례는 사람이 시작하지 않았다) */
const speakerOf = (message: OutgoingMessage, config: KernelConfig): PreparedMessage["by"] =>
    message.relay === undefined ? personOf(config) : undefined;

const prepare = (session: LiveSession, message: OutgoingMessage, config: KernelConfig): PreparedMessage =>
{
    const by = speakerOf(message, config);

    return {
        text: message.text,
        ...(message.options === undefined ? {} : { options: message.options }),
        attachments: saveAttachments(session.places.cwd, message.uploads ?? [], Date.now()),
        excerpts: message.excerpts ?? [],
        ...(message.relay === undefined ? {} : { relay: message.relay }),
        ...(by === undefined ? {} : { by }),
    };
};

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

    await runReplay(context, turn.entries, config.replaySpeed, await replayedTools(session.id, session.instance?.record.id, config));
};

const emitChanges = (context: RunContext): void =>
{
    try
    {
        const changes = workspaceChanges(context.cwd);

        context.emit({ kind: "files.changed", files: changes.files, patch: changes.patch });
    }
    catch
    {
        // git 을 읽지 못하면 바뀐 파일 카드만 서지 않는다
    }
};

const runTurn = (session: LiveSession, config: KernelConfig, message: PreparedMessage, queueId?: string): void =>
{
    const abort = new AbortController();
    const handle: TurnHandle = { abort, interrupt: async (): Promise<void> => abort.abort() };
    const context = contextOf(session, message.text, abort.signal);
    const index = session.events.filter((timed) => timed.event.kind === "user.said").length;
    const appContext = fold(session.events.map((timed) => timed.event)).appContext;
    const start = session.events.length;

    session.turn = handle;
    context.emit({
        kind: "user.said",
        text: message.text,
        ...(queueId === undefined ? {} : { queueId }),
        ...(message.options === undefined ? {} : { options: message.options }),
        ...(message.attachments.length === 0 ? {} : { attachments: message.attachments }),
        ...(message.excerpts.length === 0 ? {} : { excerpts: message.excerpts }),
        ...(message.relay === undefined ? {} : { relay: message.relay }),
        ...(message.by === undefined ? {} : { by: message.by }),
    });

    const instance = session.instance;
    // ⚠ 기억은 그 세션의 청중이 볼 수 있는 범위만 펼치고, 지금 대화의 범위에만 적는다(12b)
    const audience = audienceOf(session.seat);
    let layout: MemoryLayout | undefined;

    const run = async (): Promise<void> =>
    {
        if (instance !== undefined)
        {
            layout = await pullMemory(instance.record, audience, config);
        }

        const briefing = instance === undefined ? undefined : await briefingFor(session, await systemToolNames(instance.record.id, config), config).catch((error: unknown) =>
        {
            console.error(`[kernel] 채널 브리핑을 짓지 못했어요(${session.id})`, error);

            return undefined;
        });

        if (briefing !== undefined)
        {
            context.emit({ kind: "channel.briefed", mode: briefing.mode, text: briefing.text, tokens: briefing.tokens, cut: [...briefing.cut] });
        }

        if (session.mode === "replay")
        {
            await replayTurn(session, config, context, index);

            return;
        }

        if (config.route === "none")
        {
            context.emit({ kind: "session.failed", message: "실물 세션을 열 열쇠가 없어요. CLAUDE_API_KEY 를 넣어 주세요." });

            return;
        }

        if (!session.home)
        {
            prepareWorkspace(config.root, session.id);
        }

        const resume = sdkSessionOf(session);
        const apps = await listApps(config);
        const turnApps = await appTurn(apps, session.id, context, await withSessionCredentials(session.id, config));
        const plugins = await skillPlugins(apps, config);
        const system = await systemTurn(session.id, instance?.record.id, config);

        await runReal(turnApps.context, config, {
            ...(resume === undefined ? {} : { resume }),
            ...(message.options === undefined ? {} : { options: message.options }),
            attachments: message.attachments,
            excerpts: message.excerpts,
            ...(instance?.definition === undefined ? {} : { definition: definitionOptions(instance.definition, instance.memory, layout === undefined ? undefined : { home: instance.record.home, layout }) }),
            ...(instance?.record.budgetUsd === undefined ? {} : { budgetUsd: instance.record.budgetUsd }),
            ...(apps.length === 0 && appContext.length === 0
                ? {}
                : { apps: { servers: turnApps.servers, allowedTools: turnApps.allowedTools, context: appContext, observe: turnApps.observe, prepareInput: turnApps.prepareInput, afterTool: turnApps.afterTool, disallowedTools: turnApps.disallowedTools } }),
            ...(system === undefined ? {} : { system }),
            ...(plugins.length === 0 ? {} : { plugins }),
            ...(briefing === undefined ? {} : { briefing: briefing.text }),
            onInterrupt: (interrupt) =>
            {
                handle.interrupt = async () =>
                {
                    abort.abort();
                    await interrupt();
                };
            },
            onStopTask: (stop) =>
            {
                handle.stopTask = stop;
            },
        });
        emitChanges(context);
    };

    const syncMemory = async (): Promise<void> =>
    {
        if (instance === undefined)
        {
            return;
        }

        const paths = await pushMemory(instance.record, session.id, audience, config).catch(() => []);

        if (paths.length > 0)
        {
            context.emit({ kind: "memory.written", paths: [...paths] });
        }
    };

    // ⚠ 채널 스레드의 차례가 답으로 끝나면 그날 일지에 한 줄을 쓴다. 코디네이터는 깨우지 않는다. 실패해도 세션은 그대로 간다
    const settleThread = async (): Promise<void> =>
    {
        if (abort.signal.aborted || !session.events.slice(start).some((timed) => timed.event.kind === "session.finished"))
        {
            return;
        }

        await recordThreadTurn(session.id, config).catch((error: unknown) => console.error(`[kernel] 채널 일지를 쓰지 못했어요(${session.id})`, error));
    };

    void run()
        .catch((error: unknown) => context.emit({ kind: "session.failed", message: error instanceof Error ? error.message : String(error) }))
        .then(syncMemory)
        .then(settleThread)
        .finally(() =>
        {
            if (abort.signal.aborted)
            {
                context.emit({ kind: "turn.interrupted" });
            }

            session.turn = undefined;

            const next = session.queue.shift();

            if (next !== undefined)
            {
                runTurn(session, config, next, next.queueId);
            }
        });
};

export interface StartedSession
{
    readonly id: string;
    readonly mode: KernelMode;
}

/**
 * 세션을 어디에 묶어 여는지. 프로젝트의 스레드로, 채널 스레드의 뿌리 메시지 아래로, 또는 인스턴스로(그 정의의 버전을 고정해) 연다.
 * 코디네이터의 채널 세션(10c-4)이면 `channel` 에 그 채널과 날짜를 주고, 세션 기록의 머리에 적는다.
 */
export interface StartOptions
{
    readonly projectId?: string;
    readonly threadId?: string;
    readonly instanceId?: string;
    readonly agentId?: string;
    readonly agentVersion?: number;
    readonly channel?: { readonly key: string; readonly day: string };
    readonly title?: string;
}

export const startSession = async (message: OutgoingMessage, config: KernelConfig, options: StartOptions = {}): Promise<StartedSession> =>
{
    const id = randomUUID();
    const now = new Date();
    const header = { kind: "header", version: 1, prompt: message.text, model: config.model, recordedAt: now.toISOString(), sdkVersion: sdkVersion(config.root) } as const;

    await ensureTenant(config);

    const { environmentId, computer } = await sessionSetting(config, options.instanceId);
    const person = personOf(config);
    const { channel, ...bindings } = options;
    // ⚠ 사람이 연 세션에는 연 사람을 적는다. 사람 없이 연 세션(일정 · 웹훅 · 앱 이벤트 · 채널 세션)에는 없다
    const record = await config.store.createSession({ id, tenantId: config.tenantId, header: { ...header, mode: config.mode, ...(channel === undefined ? {} : { channel }), ...(computer === undefined ? {} : { computer }) }, createdAt: now.toISOString(), ...bindings, environmentId, ...(person === undefined ? {} : { openedBy: person.userId }) });
    const [places, instance, seat] = await Promise.all([placesOf(config, record), bindingOf(config, record), seatOf(record, config)]);

    if (record.instanceId === undefined)
    {
        prepareWorkspace(config.root, id);
    }

    const session: LiveSession = {
        id,
        tenantId: config.tenantId,
        seat,
        mode: config.mode,
        prompt: message.text,
        places,
        home: record.instanceId !== undefined,
        ...(instance === undefined ? {} : { instance }),
        startedAt: now.getTime(),
        events: [],
        listeners: new Set(),
        pending: new Map(),
        persisted: Promise.resolve(),
        persist: persister(config, id, () => live().get(id)),
        ...(config.mode === "real" ? { record: openRecorder(header, places, now) } : {}),
        queue: [],
    };

    live().set(id, session);
    runTurn(session, config, prepare(session, message, config));

    return { id, mode: config.mode };
};

/** 인스턴스로 세션을 연다. 그 배포의 컴퓨터를 세우고(멈춰 있으면 이어 쓴다) 정의의 지금 버전을 세션에 고정한다. 없는 인스턴스면 `undefined` */
export const startInstanceSession = async (
    instanceId: string,
    message: OutgoingMessage,
    config: KernelConfig,
    options: Pick<StartOptions, "projectId" | "threadId" | "channel" | "title"> = {},
): Promise<StartedSession | undefined> =>
{
    const instance = await config.store.getInstance(config.tenantId, instanceId);
    const agent = instance === undefined ? undefined : await config.store.getAgent(config.tenantId, instance.agentId);

    if (instance !== undefined && agent !== undefined)
    {
        // ⚠ 컴퓨터를 세우지 못해도 세션은 연다. 로컬 어댑터는 홈 폴더를 그대로 쓰므로 일할 자리는 이미 있다
        await startComputer(instanceId, config).catch((error: unknown) => console.error(`[kernel] 배포의 컴퓨터를 세우지 못했어요(${instanceId})`, error));
    }

    return instance === undefined || agent === undefined
        ? undefined
        : startSession(message, config, { ...options, instanceId, agentId: agent.id, agentVersion: instance.agentVersion ?? agent.version });
};

export type SendResult = "sent" | "queued" | "missing";

/** 세션에 이어 말한다. 도는 차례가 있으면 대기열에 세운다 */
export const sendMessage = async (id: string, message: OutgoingMessage, config: KernelConfig): Promise<SendResult> =>
{
    const session = await loadSession(id, config);

    if (session === undefined)
    {
        return "missing";
    }

    const prepared = prepare(session, message, config);

    if (session.turn === undefined)
    {
        runTurn(session, config, prepared);

        return "sent";
    }

    const item: QueuedItem = { ...prepared, queueId: randomUUID() };

    session.queue.push(item);
    contextOf(session, item.text, new AbortController().signal).emit({
        kind: "user.queued",
        queueId: item.queueId,
        text: item.text,
        ...(item.options === undefined ? {} : { options: item.options }),
        ...(item.attachments.length === 0 ? {} : { attachments: item.attachments }),
        ...(item.excerpts.length === 0 ? {} : { excerpts: item.excerpts }),
        ...(item.relay === undefined ? {} : { relay: item.relay }),
        ...(item.by === undefined ? {} : { by: item.by }),
    });

    return "queued";
};

/** 도는 차례를 멈춘다. 도는 차례가 없으면 `false` */
export const interruptSession = async (id: string, config: KernelConfig): Promise<boolean> =>
{
    const turn = (await liveIn(config, id))?.turn;

    if (turn === undefined)
    {
        return false;
    }

    await turn.interrupt();

    return true;
};

/** SDK 가 작업을 멈추라는 요청에 답하기를 이만큼 기다린다 */
const STOP_TIMEOUT_MS = 5000;

/**
 * 도는 차례의 백그라운드 작업 하나를 멈춘다. `taskId` 는 곁칸 줄의 번호(SDK 의 작업 번호, 또는 그 작업을 띄운 도구 호출의 번호)다.
 * 멈추라는 요청을 SDK 가 받아들이면 `true` 이고, 작업은 SDK 가 목록에서 빼면 곁칸에서 끝난다.
 *
 * ⚠ **`false` 인 때는 넷이다.** 세션이 없거나 도는 차례가 없을 때, 차례가 재생이라 SDK 의 흐름이 없을 때, 그 차례가 모르는(이미
 *    끝난) 작업일 때, SDK 가 거절하거나 5초 안에 답하지 않을 때다. SDK 는 입력이 닫힌 뒤의 요청을 말없이 버려서 답이 영영 오지
 *    않으므로 기다림에 끝을 둔다.
 */
export const stopTask = async (id: string, taskId: string, config: KernelConfig): Promise<boolean> =>
{
    const stop = (await liveIn(config, id))?.turn?.stopTask;

    if (stop === undefined)
    {
        return false;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) =>
    {
        timer = setTimeout(() => resolve(false), STOP_TIMEOUT_MS);
    });

    try
    {
        return await Promise.race([stop(taskId).catch(() => false), timeout]);
    }
    finally
    {
        clearTimeout(timer);
    }
};

/** 대기열에서 말을 뺀다 */
export const unqueue = async (id: string, queueId: string, config: KernelConfig): Promise<boolean> =>
{
    const session = await liveIn(config, id);
    const index = session?.queue.findIndex((item) => item.queueId === queueId) ?? -1;

    if (session === undefined || index === -1)
    {
        return false;
    }

    session.queue.splice(index, 1);
    contextOf(session, "", new AbortController().signal).emit({ kind: "user.unqueued", queueId });

    return true;
};

/** 대기열의 말을 맨 앞으로 옮기고 도는 차례를 멈춰 바로 보낸다 */
export const sendNow = async (id: string, queueId: string, config: KernelConfig): Promise<boolean> =>
{
    const session = await liveIn(config, id);
    const index = session?.queue.findIndex((item) => item.queueId === queueId) ?? -1;

    if (session === undefined || index === -1)
    {
        return false;
    }

    const [item] = session.queue.splice(index, 1);

    if (item !== undefined)
    {
        session.queue.unshift(item);
    }

    await interruptSession(id, config);

    return true;
};
