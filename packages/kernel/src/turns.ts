import { randomUUID } from "node:crypto";

import { audienceOf } from "@os-playground/agents";
import { fold, type ChannelInbound, type Relay, type TurnOptions } from "@os-playground/session";

import { seatOf } from "./access";
import { skillPlugins } from "./app-bundles";
import { appTurn, widgetImages } from "./app-turn";
import { filesOf } from "./app-files";
import { listApps } from "./apps";
import { saveAttachments, type Upload } from "./attachments";
import { seatLoad } from "./attach-seat";
import { workspaceChanges } from "./changes";
import { startComputer } from "./computers";
import { ensureTenant, personOf, type KernelConfig, type KernelMode } from "./config";
import { definitionOptions } from "./instances";
import { captureTurn } from "./memory-capture";
import { memoryPrompt } from "./memory-context";
import { runReal } from "./real";
import { seatKey } from "./runner/host";
import { seatDrive } from "./seat-drive";
import { prepareSeat, seatPlaces } from "./seats";
import { openRecorder, recordedTurn } from "./recordings";
import { briefingFor } from "./channel-briefing";
import { wakeOnNotes } from "./channel-session";
import { recordThreadTurn } from "./channel-wake";
import { bindingOf, contextOf, live, loadSession, persister, placesOf, sdkVersion, type LiveSession, type PreparedMessage, type QueuedItem, type TurnHandle } from "./registry";
import { runReplay } from "./replay";
import { sessionSetting, withSessionCredentials } from "./session-spec";
import type { RunContext } from "./run";
import { openProxy } from "./turn-proxy";
import { replayedTools, systemToolNames, systemTurn } from "./system-tools/turn";
import { SYSTEM_TOOLS } from "./system-tools/index";
import { turnTranscripts } from "./transcripts";
import { turnOptionsFor } from "./turn-options";
import { wideningGate, type WideningGate } from "./widening";
import { sameSaid } from "./wake-text";
import { prepareWorkspace } from "./workspace";

/**
 * 차례. 사람의 말 하나로 SDK 를(실물) 또는 녹취의 그 차례를(재생) 돌린다.
 *
 * ⚠ **한 세션에 차례는 하나씩만 돈다.** 도는 동안 보낸 말은 대기열에 서고, 차례가 끝나면 차례대로 보낸다.
 * ⚠ **「지금 보내기」는 도는 차례를 멈추고 그 말을 바로 보낸다.** 실물 앱은 도는 차례에 말을 끼워 넣는데(SDK 의 흐름 입력),
 *    이 창은 차례마다 SDK 를 새로 여는 구조라 끼워 넣지 못한다. 그 차이는 `docs/findings.md` 에 적었다.
 * ⚠ 멈추면 기다리던 승인을 거부로 풀고, 그 차례가 끝난 뒤 `turn.interrupted` 를 낸다.
 * ⚠ 실물 차례가 끝나면 작업 폴더의 바뀐 파일을 `files.changed` 로 낸다. 재생은 녹취에 적힌 것을 그대로 낸다.
 * ⚠ **인스턴스로 연 세션은 차례 앞에 메모리를 시스템 프롬프트에 넣는다**(`memory-context.ts`, 2026-11-06). 홈에 펼치지 않고 차례 뒤에 올리지도 않는다.
 *    메모리는 메모리 도구가 부를 때 드라이브에 바로 쓴다. 실물 차례에는 고정한 정의의 버전을 SDK 선택으로 옮겨 넘긴다.
 * ⚠ **실물 차례는 설치한 앱의 MCP 서버를 함께 넘긴다**(`app-turn.ts`). 화면이 붙여 둔 문맥은 사람의 말을 내기 전에 모아 그 차례의
 *    모델 입력 앞에 붙인다. 사람의 말(`user.said`)은 그대로라 재생도 같은 말로 차례를 맞춘다.
 * ⚠ **배포가 연 세션의 실물 차례에는 시스템 도구의 `os` 서버를 붙인다**(`system-tools/turn.ts`). 배포 없이 연 세션에는 붙이지 않는다.
 *    재생 차례는 도구를 돌리지 않고, 재생에서도 도는 시스템 도구(`replays`, 받은편지함 보고)만 녹취의 입력으로 처리기를 다시 부른다.
 * ⚠ **세션은 그 세션이 돈 환경을 적는다**(`environments.ts`). 배포가 연 세션은 그 배포의 환경을, 배포 없는 세션은 조직의 기본 환경을 적고,
 *    배포가 연 세션은 그 배포의 컴퓨터를 먼저 세운다(`computers.ts`).
 * ⚠ **채널 스레드의 세션이면 차례마다 브리핑을 짓는다**(`channel-briefing.ts`). 첫 차례는 채널(목적 포함) · 메모리 · 스레드의 지금까지,
 *    다음 차례는 그 뒤 다른 세션에 새로 온 말이다. `channel.briefed` 로 남기고 실물 차례의 모델 입력 맨 앞에 붙인다.
 * ⚠ **에이전트가 전한 말은 꼬리표(`relay`)를 달고 간다**(10c-4). 대기열에 서도 꼬리표가 남아 그 말로 시작한 차례가 사슬을 잇는다.
 * ⚠ **창의 사람이 보낸 말은 보낸 이(`by`)를 단다**(12b). 그 말로 시작한 차례의 승인은 그 사람만 한다(`registry.ts` 의 `answer`).
 * ⚠ **깨운 차례(사람이 보내지 않은 말로 시작한 차례)는 그 세션의 지난 차례와 같은 모델 · 노력 · 권한 방식으로 돈다**(`turn-options.ts`). 지난 차례가
 *    없으면 실려 온 고를 것, 그다음 배포의 정의다.
 * ⚠ **코디네이터의 채널 세션(10c-5)은 차례가 끝난 뒤 대기열이 비었으면 그동안 쌓인 스레드 끝 알림으로 한 번 더 깨운다**(`wakeOnNotes`). 재생은
 *    세션의 첫 말이 아니라 차례마다 같은 말의 녹취 차례를 찾는다(`findTurn`).
 */
export interface OutgoingMessage
{
    readonly text: string;
    readonly options?: TurnOptions;
    readonly uploads?: ReadonlyArray<Upload>;
    readonly excerpts?: ReadonlyArray<string>;
    /** 에이전트가 시스템 도구로 전한 말이면 그 꼬리표. 사람의 말에는 없다 */
    readonly relay?: Relay;
    /** 사람이 채널에서 남겨 코디네이터의 채널 세션에 보내는 말이면 그 스레드와 사람(10c-5) */
    readonly inbound?: ChannelInbound;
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
        attachments: saveAttachments(session.places.cwd, session.id, message.uploads ?? [], Date.now()),
        excerpts: message.excerpts ?? [],
        ...(message.relay === undefined ? {} : { relay: message.relay }),
        ...(by === undefined ? {} : { by }),
        ...(message.inbound === undefined ? {} : { inbound: message.inbound }),
    };
};

/** 이 세션에서 SDK 가 마지막으로 알려 준 세션 번호. 실물 세션을 이어 갈 때 `resume` 에 준다 */
const sdkSessionOf = (session: LiveSession): string | undefined =>
    session.events.map((timed) => timed.event).reduce<string | undefined>((found, event) => (event.kind === "session.started" ? event.sessionId : found), undefined);

const replayTurn = async (session: LiveSession, config: KernelConfig, context: RunContext, index: number): Promise<void> =>
{
    const said = session.events.flatMap((timed) => (timed.event.kind === "user.said" ? [timed.event.text] : []));
    const turn = recordedTurn({ prompt: session.prompt, places: session.places, said, ...(session.channel === undefined ? {} : { channel: session.channel }) }, index);

    if (turn === "missing")
    {
        context.emit({ kind: "session.failed", message: "이 말의 녹취가 없어요. 실물 모드(KERNEL_MODE=real)로 한 번 돌려 녹취를 남겨 주세요." });

        return;
    }

    if (turn === undefined || !sameSaid(turn.said, context.prompt))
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

const runTurn = (session: LiveSession, config: KernelConfig, sent: PreparedMessage, queueId?: string): void =>
{
    // ⚠ 깨운 차례는 그 세션이 쓰던 고를 것을 잇는다(`turn-options.ts`). 정한 것을 `user.said` 에 적어 다음에 깨운 차례가 읽는다
    const options = turnOptionsFor(session.events.map((timed) => timed.event), sent, session.instance?.definition);
    const { options: _sent, ...rest } = sent;
    const message: PreparedMessage = { ...rest, ...(options === undefined ? {} : { options }) };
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
        ...(message.inbound === undefined ? {} : { inbound: message.inbound }),
    });

    const instance = session.instance;
    const audience = audienceOf(session.seat);
    // ⚠ DM 에서 더 넓은 자리에 쓰기의 허락 장부는 실물 차례마다 하나다(2026-11-06)
    let gate: WideningGate | undefined;

    const run = async (): Promise<void> =>
    {
        const briefing = instance === undefined ? undefined : await briefingFor(session, await systemToolNames(session.id, instance.record.id, config), config).catch((error: unknown) =>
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

        const seat = seatKey(session.id, instance?.record.id, session.seat);
        // ⚠ 배포의 세션은 그 자리의 디스크에 공간을 맞춘다(`seat-drive.ts`). 맞추지 못해도 차례는 돈다(드라이브 없이)
        //    작업 폴더(머리의 `seat`)와 드라이브의 자리(지금 정한 자리)가 어긋나면 드라이브를 붙이지 않는다. 둘이 다른 자리를 가리키면 안 된다
        const seated = seatPlaces(seat);
        const seatDisk = instance === undefined || seated === undefined || seated.work !== session.places.cwd ? undefined : prepareSeat(config.root, seat);
        const drive = instance === undefined || seatDisk === undefined ? undefined : await seatDrive(session.id, { id: instance.record.id, name: instance.record.name }, seatDisk, config).catch((error: unknown) =>
        {
            console.error(`[kernel] 자리의 드라이브를 정하지 못했어요(${session.id})`, error);

            return undefined;
        });

        const resume = sdkSessionOf(session);
        // ⚠ 배포가 있는 세션은 그 자리에 붙은 앱과 독립 스킬만 싣는다(`attach-seat.ts`). 배포 없는 세션은 설치한 앱을 모두 싣는다
        const loadedSeat = await seatLoad(session.id, instance?.record.id, await listApps(config), config);
        const apps = loadedSeat.apps;
        const turnApps = await appTurn(apps, session.id, context, await withSessionCredentials(session.id, config));
        const appSkills = await skillPlugins(apps, config);
        const plugins = [...appSkills.plugins, ...loadedSeat.skills.plugins];
        const names = [...appSkills.names, ...loadedSeat.skills.names];
        // ⚠ 메모리는 그 세션의 자격으로 읽는다. 읽지 못해도 차례는 돈다(메모리 없이)
        const memory = instance === undefined ? undefined : await memoryPrompt(session.id, instance.record.id, config).catch((error: unknown) =>
        {
            console.error(`[kernel] 메모리를 읽지 못했어요(${session.id})`, error);

            return undefined;
        });
        const definition = instance?.definition === undefined ? undefined : definitionOptions(instance.definition, memory, names);

        // ⚠ 정의가 적었지만 싣지 못한 스킬은 알릴 사건 종류가 없어 서버 기록에만 남긴다. 세션 화면에는 보이지 않는다
        //   (`docs/decisions/2026-11-06-정의의-스킬은-설치한-앱의-스킬을-가리키고-SDK-의-필터로-넘긴다.md`)
        if (definition?.droppedSkills !== undefined)
        {
            console.warn(`[kernel] 정의의 스킬을 싣지 않았어요(${session.id}): ${definition.droppedSkills.map((dropped) => `${dropped.skill.skill_id}(${dropped.reason})`).join(", ")}`);
        }

        const system = await systemTurn(session.id, instance?.record.id, config, SYSTEM_TOOLS);
        // ⚠ 허락은 그 차례의 `os` 창구 장부에 적는다. 시스템 도구가 없는 차례에는 넓힐 쓰기도 없다
        gate = instance === undefined || system === undefined ? undefined : wideningGate({ sessionId: session.id, instanceId: instance.record.id }, audience, config, system.approve);
        // ⚠ 모델의 열쇠와 앱 서버의 열쇠는 실행기에 주지 않고 서버의 대리 창구 뒤에 둔다(`turn-proxy.ts`). `os` 서버는 제 열쇠가 따로 있어 넣지 않는다
        const proxy = process.env.KERNEL_TURN_PROXY === "off" ? undefined : openProxy({ sessionId: session.id, tenantId: config.tenantId, sdkEnv: config.sdkEnv, servers: { ...(definition?.mcpServers ?? {}), ...turnApps.servers } });

        // ⚠ 시스템 도구의 차례는 끝나면 창구의 장부에서 지운다. 그 뒤로는 그 차례의 열쇠가 듣지 않는다(`system-tools/remote.ts`)
        try
        {
            await runReal(turnApps.context, config, {
                ...(resume === undefined ? {} : { resume }),
                ...(message.options === undefined ? {} : { options: message.options }),
                // ⚠ 화면 상태의 imageIds 는 사람의 그림 첨부와 같은 길로 모델에 그림으로 간다. 사건(`user.said`)에는 적지 않는다
                attachments: [...message.attachments, ...widgetImages(appContext, filesOf(session.id, session.events.map((timed) => timed.event)))],
                excerpts: message.excerpts,
                ...(definition === undefined ? {} : { definition }),
                ...(instance?.record.budgetUsd === undefined ? {} : { budgetUsd: instance.record.budgetUsd }),
                ...(apps.length === 0 && appContext.length === 0
                    ? {}
                    : { apps: { servers: turnApps.servers, allowedTools: turnApps.allowedTools, disallowedTools: turnApps.disallowedTools, context: appContext, observe: turnApps.observe, prepareInput: turnApps.prepareInput, afterTool: turnApps.afterTool, ...(turnApps.note === undefined ? {} : { note: turnApps.note }) } }),
                ...(system === undefined ? {} : { system }),
                ...(proxy === undefined ? {} : { proxy }),
                ...(plugins.length === 0 ? {} : { plugins }),
                ...(briefing === undefined ? {} : { briefing: briefing.text }),
                ...(gate === undefined ? {} : { widening: gate }),
                ...(drive === undefined ? {} : { drive }),
                transcripts: turnTranscripts(session.id, config),
                seat,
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
        }
        finally
        {
            await system?.release();
            proxy?.release();
        }
        emitChanges(context);
    };

    // ⚠ 채널 스레드가 그 차례에서 끝났으면 코디네이터의 채널 세션에 알린다(10c-5). 멈춘 차례는 알리지 않는다. 실패해도 세션은 그대로 간다
    const settleThread = async (): Promise<void> =>
    {
        if (abort.signal.aborted || !session.events.slice(start).some((timed) => timed.event.kind === "session.finished" || timed.event.kind === "session.failed"))
        {
            return;
        }

        const closed = await recordThreadTurn(session.id, config).catch((error: unknown) => console.error(`[kernel] 끝난 스레드를 알리지 못했어요(${session.id})`, error));

        // ⚠ 끝난 차례를 메모리의 날것으로 쌓는다(2026-11-06). 정리는 시계의 정리기가 한다
        await captureTurn({ sessionId: session.id, seat: session.seat, ...(instance === undefined ? {} : { instanceId: instance.record.id }), events: session.events.slice(start).map((timed) => timed.event), turn: index, closed: closed !== undefined }, config).catch((error: unknown) => console.error(`[kernel] 차례를 메모리의 날것으로 쌓지 못했어요(${session.id})`, error));
    };

    void run()
        .catch((error: unknown) => context.emit({ kind: "session.failed", message: error instanceof Error ? error.message : String(error) }))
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

                return;
            }

            for (const resolve of session.idleWaiters.splice(0))
            {
                resolve();
            }

            // ⚠ 코디네이터의 채널 세션이면 이 차례가 도는 동안 쌓인 스레드 끝 알림을 한 차례로 넘긴다(10c-5)
            if (session.channel !== undefined)
            {
                void wakeOnNotes(session.channel, session.id, config).catch((error: unknown) => console.error(`[kernel] 채널 세션을 깨우지 못했어요(${session.id})`, error));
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
 * 코디네이터의 채널 세션(10c-5)이면 `channel` 에 그 채널을 주고, 세션 기록의 머리에 적는다.
 */
export interface StartOptions
{
    readonly projectId?: string;
    readonly threadId?: string;
    readonly instanceId?: string;
    readonly agentId?: string;
    readonly agentVersion?: number;
    readonly channel?: { readonly key: string };
    readonly title?: string;
    /**
     * 배포의 실행으로 연다(「지금 실행」, 2026-11-06). 일정 · 웹훅 · 앱 이벤트로 깨운 실행과 같이 연 사람을 적지 않아 청중이 조직이고, 누른 사람은
     * 첫 말의 보낸 이(`by`)로만 남아 그 차례의 승인을 한다
     */
    readonly run?: true;
}

/** 세션을 연다. 차례는 돌리지 않는다. 머리의 첫 말은 `prompt` 다 */
const openSession = async (prompt: string, config: KernelConfig, options: StartOptions): Promise<LiveSession> =>
{
    const id = randomUUID();
    const now = new Date();
    const header = { kind: "header", version: 1, prompt, model: config.model, recordedAt: now.toISOString(), sdkVersion: sdkVersion(config.root) } as const;

    await ensureTenant(config);

    const { environmentId, computer } = await sessionSetting(config, options.instanceId);
    const { channel, run, ...bindings } = options;
    const person = run === true ? undefined : personOf(config);
    // ⚠ 배포의 세션은 그 자리(배포 × 채널 · DM)의 작업 폴더에서 일한다. 자리는 세션을 적기 전에 그 세션이 설 자리로 정해 머리에 남긴다(`seats.ts`)
    const opened = person === undefined ? {} : { openedBy: person.userId };
    const seat = await seatOf({ ...bindings, ...opened, header: { ...header, ...(channel === undefined ? {} : { channel }) } }, config);
    const seatName = bindings.instanceId === undefined ? undefined : seatKey(id, bindings.instanceId, seat);
    // ⚠ 사람이 연 세션에는 연 사람을 적는다. 사람 없이 연 세션(일정 · 웹훅 · 앱 이벤트 · 채널 세션)과 배포의 실행(「지금 실행」)에는 없다
    const record = await config.store.createSession({ id, tenantId: config.tenantId, header: { ...header, mode: config.mode, ...(channel === undefined ? {} : { channel }), ...(computer === undefined ? {} : { computer }), ...(seatName === undefined ? {} : { seat: seatName }) }, createdAt: now.toISOString(), ...bindings, environmentId, ...opened });
    const [places, instance] = await Promise.all([placesOf(config, record), bindingOf(config, record)]);

    if (record.instanceId === undefined)
    {
        prepareWorkspace(config.root, id);
    }
    else if (seatName !== undefined)
    {
        prepareSeat(config.root, seatName);
    }

    const session: LiveSession = {
        id,
        tenantId: config.tenantId,
        seat,
        mode: config.mode,
        prompt,
        places,
        home: record.instanceId !== undefined,
        ...(instance === undefined ? {} : { instance }),
        ...(channel === undefined ? {} : { channel: channel.key }),
        startedAt: now.getTime(),
        events: [],
        listeners: new Set(),
        pending: new Map(),
        questions: new Map(),
        persisted: Promise.resolve(),
        persist: persister(config, id, () => live().get(id)),
        ...(config.mode === "real" ? { record: openRecorder(header, places, now) } : {}),
        queue: [],
        idleWaiters: [],
    };

    live().set(id, session);

    return session;
};

export const startSession = async (message: OutgoingMessage, config: KernelConfig, options: StartOptions = {}): Promise<StartedSession> =>
{
    const session = await openSession(message.text, config, options);

    runTurn(session, config, prepare(session, message, config));

    return { id: session.id, mode: config.mode };
};

type InstanceOptions = Pick<StartOptions, "projectId" | "threadId" | "channel" | "title" | "run">;

/** 인스턴스로 열 때의 묶음. 그 배포의 컴퓨터를 세우고(멈춰 있으면 이어 쓴다) 정의의 지금 버전을 고정한다. 없는 인스턴스면 `undefined` */
const instanceOptions = async (instanceId: string, config: KernelConfig, options: InstanceOptions): Promise<StartOptions | undefined> =>
{
    const instance = await config.store.getInstance(config.tenantId, instanceId);
    const agent = instance === undefined ? undefined : await config.store.getAgent(config.tenantId, instance.agentId);

    if (instance === undefined || agent === undefined)
    {
        return undefined;
    }

    // ⚠ 컴퓨터를 세우지 못해도 세션은 연다. 로컬 어댑터는 홈 폴더를 그대로 쓰므로 일할 자리는 이미 있다
    await startComputer(instanceId, config).catch((error: unknown) => console.error(`[kernel] 배포의 컴퓨터를 세우지 못했어요(${instanceId})`, error));

    return { ...options, instanceId, agentId: agent.id, agentVersion: instance.agentVersion ?? agent.version };
};

/** 인스턴스로 세션을 연다. 그 배포의 컴퓨터를 세우고 정의의 지금 버전을 세션에 고정한다. 없는 인스턴스면 `undefined` */
export const startInstanceSession = async (instanceId: string, message: OutgoingMessage, config: KernelConfig, options: InstanceOptions = {}): Promise<StartedSession | undefined> =>
{
    const bound = await instanceOptions(instanceId, config, options);

    return bound === undefined ? undefined : startSession(message, config, bound);
};

/**
 * 인스턴스로 세션을 열기만 하고 차례는 돌리지 않는다. 코디네이터의 채널 세션(10c-5)이 첫 말보다 스레드 끝 알림을 먼저 받을 때 쓴다.
 * 머리의 첫 말은 비어 있고, 재생은 차례마다 같은 말로 녹취를 찾는다. 없는 인스턴스면 `undefined` 다.
 */
export const openInstanceSession = async (instanceId: string, config: KernelConfig, options: InstanceOptions = {}): Promise<StartedSession | undefined> =>
{
    const bound = await instanceOptions(instanceId, config, options);

    return bound === undefined ? undefined : { id: (await openSession("", config, bound)).id, mode: config.mode };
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
        ...(item.inbound === undefined ? {} : { inbound: item.inbound }),
    });

    return "queued";
};
