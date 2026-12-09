import { randomUUID } from "node:crypto";

import { fold, type ChannelInbound, type CommentOrigin, type Mention, type Relay, type TriggerOrigin, type TurnOptions, type WorkflowOrigin } from "@os-playground/session";

import { seatOf } from "./access";
import { saveAttachments, type Upload } from "./attachments";
import { startComputer } from "./computers";
import { ensureTenant, personOf, type KernelConfig, type KernelMode } from "./config";
import { captureTurn } from "./memory-capture";
import { bindTape, noteTapeSession, scenarioOptions, tapeForPrompt } from "./model-tape";
import { controlsSession, opensSessionWith } from "./project-control";
import { seatKey } from "./runner/host";
import { prepareSeat } from "./seats";
import { openRecorder, recordedTurn, recordsTurns } from "./recordings";
import { wakeOnNotes } from "./channel-session";
import { recordThreadTurn } from "./channel-wake";
import { noteStoppedTurn } from "./task-watch";
import { recordCommentTurn } from "./widget-comment-calls";
import { settleAgentTurn } from "./workflow/agent-node";
import { bindingOf, contextOf, live, loadSession, persister, placesOf, sdkVersion, type LiveSession, type PreparedMessage, type QueuedItem, type TurnHandle } from "./registry";
import { runReplay } from "./replay";
import { sessionSetting } from "./session-spec";
import type { RunContext } from "./run";
import { replayedTools } from "./system-tools/turn";
import { briefTurn, realTurn } from "./turn-real";
import { turnOptionsFor } from "./turn-options";
import { durablePort } from "./durable-port";
import { handOff, queueRemote, saidOf, turnOpen } from "./durable";
import { sameSaid } from "./wake-text";
import { prepareWorkspace } from "./workspace";
import { seedForSession } from "./repository-seed";
import { instanceWithDefinition } from "./instance-definition";

/**
 * 턴. 사람의 메시지 하나로 SDK 를(실물) 또는 녹화의 그 턴을(재생) 실행한다.
 *
 * ⚠ **한 세션에 턴은 하나씩만 실행된다.** 실행되는 동안 보낸 메시지는 대기열에 서고, 턴이 끝나면 차례대로 보낸다.
 * ⚠ **실물 턴의 조합(메모리 · 앱 · 시스템 도구 · 대리 창구)은 `turn-real.ts` 에 있다.** 창이 Workflow 포트를 넣었으면 실물 턴은 `user.said` 만 내고
 *    워크플로로 넘기며, 대기열 · 승인의 답 · 정리는 `durable.ts` 가 DB 로 맡는다. 아래 설명은 한 서버에서 끝까지 실행되는 턴 기준이다.
 * ⚠ **「지금 보내기」는 실행되는 턴을 멈추고 그 말을 바로 보낸다.** 실물 앱은 실행되는 턴에 말을 끼워 넣는데(SDK 의 흐름 입력),
 *    이 창은 턴마다 SDK 를 새로 여는 구조라 끼워 넣지 못한다. 그 차이는 `docs/findings.md` 에 적었다.
 * ⚠ 멈추면 기다리던 승인을 거부로 풀고, 그 턴이 끝난 뒤 `turn.interrupted` 를 낸다.
 * ⚠ 실물 턴이 드라이브에 새 버전을 올리면 그 변경을 `files.changed` 로 낸다(`seat-drive.ts`). 재생은 녹화에 적힌 것을 그대로 낸다.
 * ⚠ **인스턴스로 연 세션은 턴 앞에 메모리를 시스템 프롬프트에 넣는다**(`memory-context.ts`, 2026-11-06). 홈에 펼치지 않고 턴 뒤에 올리지도 않는다.
 *    메모리는 메모리 도구가 호출할 때 드라이브에 바로 쓴다. 실물 턴에는 고정한 에이전트 정의의 버전을 SDK 선택으로 옮겨 넘긴다.
 * ⚠ **실물 턴은 설치한 앱의 MCP 서버를 함께 넘긴다**(`app-turn.ts`). 화면이 붙여 둔 문맥은 사람의 메시지를 내기 전에 모아 그 턴의
 *    모델 입력 앞에 붙인다. 사람의 메시지(`user.said`)는 그대로라 재생도 같은 말로 차례를 맞춘다.
 * ⚠ **고용한 에이전트가 연 세션의 실물 턴에는 시스템 도구의 `os` 서버를 붙인다**(`system-tools/turn.ts`). 고용한 에이전트 없이 연 세션에는 붙이지 않는다.
 *    재생 턴은 도구를 실행하지 않고, 재생에서도 실행되는 시스템 도구(`replays`, 받은편지함 보고)만 녹화의 입력으로 처리기를 다시 호출한다.
 * ⚠ **세션은 그 세션이 실행된 환경을 적는다**(`environments.ts`). 고용한 에이전트가 연 세션은 그 고용한 에이전트의 환경을, 고용한 에이전트 없는 세션은 실행 주체의 기본 환경을 적고,
 *    고용한 에이전트가 연 세션은 그 고용한 에이전트의 컴퓨터를 먼저 세운다(`computers.ts`).
 * ⚠ **채널 스레드의 세션이면 턴마다 브리핑을 짓는다**(`channel-briefing.ts`). 첫 턴은 채널(목적 포함) · 메모리 · 스레드의 지금까지,
 *    다음 턴은 그 뒤 다른 세션에 새로 온 말이다. `channel.briefed` 로 남기고 실물 턴의 모델 입력 맨 앞에 붙인다.
 * ⚠ **에이전트가 전한 말은 꼬리표(`relay`)를 달고 간다**(10c-4). 대기열에 서도 꼬리표가 남아 그 말로 시작한 턴이 사슬을 잇는다.
 * ⚠ **창의 사람이 보낸 메시지는 보낸 이(`by`)를 단다**(12b). 그 말로 시작한 턴의 승인은 그 사람만 한다(`registry.ts` 의 `answer`).
 * ⚠ **실행한 턴(사람이 보내지 않은 말로 시작한 턴)은 그 세션의 지난 턴과 같은 모델 · 노력 · 권한 방식으로 실행된다**(`turn-options.ts`). 지난 턴이
 *    없으면 실려 온 선택할 것, 그다음 고용한 에이전트의 에이전트 정의다.
 * ⚠ **코디네이터의 채널 세션(10c-5)은 턴이 끝난 뒤 대기열이 비었으면 그동안 쌓인 스레드 끝 알림으로 한 번 더 실행한다**(`wakeOnNotes`). 재생은
 *    세션의 첫 메시지가 아니라 턴마다 같은 말의 녹화 턴을 찾는다(`findTurn`).
 */
export interface OutgoingMessage
{
    readonly text: string;
    readonly options?: TurnOptions;
    readonly uploads?: ReadonlyArray<Upload>;
    readonly excerpts?: ReadonlyArray<string>;
    /** 사람이 `@` 로 선택한 파일 · 채널 · 앱(2026-11-08, `mention-context.ts`) */
    readonly mentions?: ReadonlyArray<Mention>;
    /** 에이전트가 시스템 도구로 전한 말이면 그 꼬리표. 사람의 메시지에는 없다 */
    readonly relay?: Relay;
    /** 사람이 채널에서 남겨 코디네이터의 채널 세션에 보내는 말이면 그 스레드와 사람(10c-5) */
    readonly inbound?: ChannelInbound;
    /** 앱 화면의 댓글에서 에이전트를 멘션한 말이면 그 스레드(2b, `widget-comments.ts`) */
    readonly comment?: CommentOrigin;
    /** 끝난 스레드의 알림으로 커널이 실행한 말이면 참(2026-11-17). 창은 말풍선 대신 한 줄로 세운다 */
    readonly wake?: true;
    /** 프로젝트의 트리거가 실행한 말이면 그 줄(2026-11-18, `trigger-fire.ts`). 그 말로 시작한 턴은 사람이 없는 턴이다 */
    readonly trigger?: TriggerOrigin;
    /** 워크플로의 에이전트 노드가 맡긴 말이면 그 실행과 자리(2026-11-27, `workflow/agent-node.ts`). 그 말로 시작한 턴은 사람이 없는 턴이다 */
    readonly workflow?: WorkflowOrigin;
}

/** 말을 보낸 사람. 창의 사람이 보낸 메시지에만 싣고, 에이전트가 전한 말에는 싣지 않는다(그 턴은 사람이 시작하지 않았다) */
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
        ...(message.mentions === undefined || message.mentions.length === 0 ? {} : { mentions: message.mentions }),
        ...(message.relay === undefined ? {} : { relay: message.relay }),
        ...(by === undefined ? {} : { by }),
        ...(message.inbound === undefined ? {} : { inbound: message.inbound }),
        ...(message.comment === undefined ? {} : { comment: message.comment }),
        ...(message.wake === true ? { wake: true as const } : {}),
        ...(message.trigger === undefined ? {} : { trigger: message.trigger }),
        ...(message.workflow === undefined ? {} : { workflow: message.workflow }),
    };
};

/** 테이프로 재생하는 턴의 자리 키. 대리 창구의 모델 길을 열기만 하고, 어디에도 듣지 않는다 */
const TAPE_KEY = "tape-replay";

/**
 * 테이프로 재생할 턴의 설정. 세션의 첫 메시지에 맞는 테이프가 있으면 그 세션에 묶고, 진짜 키가 있어도 자리 키로 바꿔 봉인한다.
 * 묶음을 잃은 서버로 모델 호출이 가도 위에서 401 로 닫혀, 재생 모드에서 진짜 모델이 진짜 도구를 몰지 않는다(보안 리뷰 2026-11-09).
 * 대리를 끈 서버에서는 클로드 코드가 모델을 바로 호출하므로 테이프를 쓰지 않는다
 */
const tapedConfig = (session: LiveSession, config: KernelConfig): { readonly config: KernelConfig; readonly options: TurnOptions } | undefined =>
{
    const name = process.env.KERNEL_TURN_PROXY === "off" ? undefined : tapeForPrompt(session.prompt, config.root);
    const scenario = name === undefined ? undefined : bindTape(session.id, name, config.root, session.prompt);

    if (scenario === undefined)
    {
        return undefined;
    }

    const { ANTHROPIC_AUTH_TOKEN: _token, ANTHROPIC_BASE_URL: _base, ...rest } = config.sdkEnv;

    return { config: { ...config, sdkEnv: { ...rest, ANTHROPIC_API_KEY: TAPE_KEY } }, options: scenarioOptions(scenario) };
};

/** 재생 모드에서 첫 메시지에 맞는 테이프가 없을 때의 안내 */
const NO_TAPE = "이 말의 테이프가 없어요. 시나리오를 만들고 npm run record 로 떠 주세요.";

const replayTurn = async (session: LiveSession, config: KernelConfig, context: RunContext, index: number): Promise<void> =>
{
    const said = session.events.flatMap((timed) => (timed.event.kind === "user.said" ? [timed.event.text] : []));
    const turn = recordedTurn({ prompt: session.prompt, places: session.places, said, byTurn: session.channel !== undefined }, index);

    if (turn === "missing")
    {
        context.emit({ kind: "session.failed", message: "이 말은 아직 녹화에 없어요. 실물 모드로 한 번 실행해 녹화를 남겨 주세요." });

        return;
    }

    if (turn === undefined || !sameSaid(turn.said, context.prompt))
    {
        context.emit({ kind: "session.failed", message: turn === undefined ? "녹화가 여기서 끝나요. 이어 말한 턴은 실물 모드로 녹화를 남겨 주세요." : `녹화와 다른 말이에요. 녹화에 있는 말은 「${turn.said}」예요.` });

        return;
    }

    await runReplay(context, turn.entries, config.replaySpeed, await replayedTools(session.id, session.instance?.record.id, config));
};

const runTurn = (session: LiveSession, config: KernelConfig, sent: PreparedMessage, queueId?: string): void =>
{
    // ⚠ 실행한 턴은 그 세션이 쓰던 선택할 것을 잇는다(`turn-options.ts`). 정한 것을 `user.said` 에 적어 다음에 실행한 턴이 읽는다
    const options = turnOptionsFor(session.events.map((timed) => timed.event), sent, session.instance?.definition);
    const { options: _sent, ...rest } = sent;
    const message: PreparedMessage = { ...rest, ...(options === undefined ? {} : { options }) };
    const abort = new AbortController();
    const handle: TurnHandle = { abort, interrupt: async (): Promise<void> => abort.abort() };
    const context = contextOf(session, message.text, abort.signal);
    const index = session.events.filter((timed) => timed.event.kind === "user.said").length;
    const appContext = fold(session.events.map((timed) => timed.event)).appContext;
    const start = session.events.length;

    const port = session.mode === "real" ? durablePort() : undefined;

    // ⚠ 워크플로가 있으면 실물 턴은 이 서버에서 실행하지 않는다. `user.said` 를 내고 실행을 연 뒤 돌아온다(`durable.ts`)
    if (port !== undefined)
    {
        context.emit(saidOf(message, queueId));
        void handOff(session, port, { tenantId: config.tenantId, principal: config.principal, sessionId: session.id, message, start, index, appContext })
            .catch((error: unknown) => context.emit({ kind: "session.failed", message: `턴을 워크플로에 넘기지 못했어요: ${error instanceof Error ? error.message : String(error)}` }));

        return;
    }

    session.turn = handle;
    context.emit(saidOf(message, queueId));

    const instance = session.instance;

    const run = async (): Promise<void> =>
    {
        const briefing = await briefTurn(session, config, context);

        if (session.mode === "replay")
        {
            const taped = tapedConfig(session, config);

            // ⚠ 첫 메시지에 맞는 테이프가 있으면 진짜 턴을 시나리오의 모델 · 노력 · 권한 방식으로 실행하고 모델만 테이프가 답한다(2026-11-09). 없으면 옛 이벤트 녹화를 재생한다
            if (taped !== undefined)
            {
                await realTurn(session, taped.config, context, { message: { ...message, options: taped.options }, handle, appContext, ...(briefing === undefined ? {} : { briefing }) });

                return;
            }

            // ⚠ 옛 이벤트 녹화는 커널 시험(`KERNEL_EVENT_REPLAY=on`)에서만 재생한다(2026-11-11). 창 · e2e 의 재생은 테이프만 쓰고, 테이프가 없으면 멈춘다
            if (process.env.KERNEL_EVENT_REPLAY !== "on")
            {
                context.emit({ kind: "session.failed", message: NO_TAPE });

                return;
            }

            await replayTurn(session, config, context, index);

            return;
        }

        // ⚠ 테이프를 뜨는 중이면 이 세션의 첫 메시지를 적는다. 에이전트가 연 세션은 재생에서 이 줄로 제 테이프 줄을 찾는다(2026-11-10)
        noteTapeSession(session.id, session.prompt);
        await realTurn(session, config, context, { message, handle, appContext, ...(briefing === undefined ? {} : { briefing }) });
    };

    // ⚠ 채널 스레드가 그 턴에서 끝났으면 코디네이터의 채널 세션에 알린다(10c-5). 멈춘 턴은 알리지 않는다. 실패해도 세션은 그대로 간다
    const settleThread = async (): Promise<void> =>
    {
        if (abort.signal.aborted || !session.events.slice(start).some((timed) => timed.event.kind === "session.finished" || timed.event.kind === "session.failed"))
        {
            return;
        }

        const closed = await recordThreadTurn(session.id, config).catch((error: unknown) => console.error(`[kernel] 끝난 스레드를 알리지 못했어요(${session.id})`, error));
        const turnEvents = session.events.slice(start).map((timed) => timed.event);

        // ⚠ 댓글에서 호출한 턴이면 마지막 답을 그 스레드에 에이전트의 댓글로 단다(2026-11-09, 2b)
        await recordCommentTurn(session.id, turnEvents, instance?.record.id, config).catch((error: unknown) => console.error(`[kernel] 댓글 스레드에 답을 달지 못했어요(${session.id})`, error));

        // ⚠ 끝난 턴을 메모리의 날것으로 쌓는다(2026-11-06). 정리는 시계의 정리기가 한다
        await captureTurn({ sessionId: session.id, seat: session.seat, ...(instance === undefined ? {} : { instanceId: instance.record.id }), events: turnEvents, turn: index, closed: closed !== undefined }, config).catch((error: unknown) => console.error(`[kernel] 턴을 메모리의 날것으로 쌓지 못했어요(${session.id})`, error));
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

            // ⚠ 담당한 작업 스레드의 턴이 실패하거나 멈췄으면 작업 감시자가 그 작업의 담당을 놓게 한다(2026-11-23, 3단계)
            void noteStoppedTurn(session.id, session.events.slice(start).map((timed) => timed.event), config).catch((error: unknown) => console.error(`[kernel] 멈춘 턴을 작업 감시자에게 알리지 못했어요(${session.id})`, error));

            // ⚠ 워크플로가 맡긴 말로 시작한 턴이면 마지막 답이나 실패를 그 실행의 자리에 넘긴다(2026-11-27). 멈춘 턴도 넘겨 코드가 기한까지 기다리지 않는다
            void settleAgentTurn(session.id, session.events.slice(start).map((timed) => timed.event), config).catch((error: unknown) => console.error(`[kernel] 워크플로에 에이전트의 결과를 넘기지 못했어요(${session.id})`, error));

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

            // ⚠ 코디네이터의 채널 세션이면 이 턴이 실행되는 동안 쌓인 스레드 끝 알림을 한 차례로 넘긴다(10c-5)
            if (session.channel !== undefined)
            {
                void wakeOnNotes(session.channel, session.id, config).catch((error: unknown) => console.error(`[kernel] 채널 세션을 실행하지 못했어요(${session.id})`, error));
            }
        });
};

export interface StartedSession
{
    readonly id: string;
    readonly mode: KernelMode;
}

/**
 * 세션을 어디에 묶어 여는지. 프로젝트의 스레드로, 채널 스레드의 뿌리 메시지 아래로, 또는 인스턴스로(그 에이전트 정의의 버전을 고정해) 연다.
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
    /** 작업의 세션이면 그 작업(2026-12-09). 세션을 적은 뒤 묶고, 그 작업에 같은 에이전트의 세션이 이미 있으면 묶지 못한다(INV-AGENT-02) */
    readonly taskId?: string;
    /** 세션 번호를 부르는 쪽이 정한다(워크플로의 에이전트 노드: 실행과 자리에서 정한 번호라 다시 돌려도 같은 세션을 찾는다) */
    readonly id?: string;
    /** 프로젝트의 일하는 세션(스레드)이다(2026-12-09). 그 에이전트가 프로젝트의 구성원인지는 `startWorkSession` 이 먼저 본다. `instanceOptions` 가 걷어 세션 기록에는 적지 않는다 */
    readonly work?: true;
    /**
     * 고용한 에이전트의 실행으로 연다(「지금 실행」, 2026-11-06). 스케줄러 · 웹훅 · 앱 이벤트로 실행한 실행과 같이 연 사람을 적지 않아 청중이 조직이고, 누른 사람은
     * 첫 메시지의 보낸 이(`by`)로만 남아 그 턴의 승인을 한다
     */
    readonly run?: true;
}

/** 세션을 연다. 턴은 실행하지 않는다. 머리의 첫 메시지는 `prompt` 다 */
const openSession = async (prompt: string, config: KernelConfig, options: StartOptions): Promise<LiveSession> =>
{
    const id = options.id ?? randomUUID();
    const now = new Date();
    const header = { kind: "header", version: 1, prompt, model: config.model, recordedAt: now.toISOString(), sdkVersion: sdkVersion(config.root) } as const;

    await ensureTenant(config);

    const { environmentId, computer } = await sessionSetting(config, options.instanceId);
    const { channel, run, taskId, ...bindings } = options;
    const person = run === true ? undefined : personOf(config);
    // ⚠ 고용한 에이전트의 세션은 그 자리(고용한 에이전트 × 채널 · 연 사람)의 작업 폴더에서 일한다. 자리는 세션을 적기 전에 그 세션이 설 자리로 정해 머리에 남긴다(`seats.ts`)
    const opened = person === undefined ? {} : { openedBy: person.userId };
    const seat = await seatOf({ ...bindings, ...opened, header: { ...header, ...(channel === undefined ? {} : { channel }) } }, config);
    const seatName = bindings.instanceId === undefined ? undefined : seatKey(id, bindings.instanceId, seat);
    // ⚠ 사람이 연 세션에는 연 사람을 적는다. 사람 없이 연 세션(스케줄러 · 웹훅 · 앱 이벤트 · 채널 세션)과 고용한 에이전트의 실행(「지금 실행」)에는 없다
    const record = await config.store.createSession({ id, tenantId: config.tenantId, header: { ...header, mode: config.mode, ...(channel === undefined ? {} : { channel }), ...(computer === undefined ? {} : { computer }), ...(seatName === undefined ? {} : { seat: seatName }) }, createdAt: now.toISOString(), ...bindings, ...(environmentId === undefined ? {} : { environmentId }), ...opened });
    if (taskId !== undefined)
    {
        await config.store.setSessionTask(config.tenantId, record.id, taskId);
    }

    const [places, instance] = await Promise.all([placesOf(config, record), bindingOf(config, record)]);

    // ⚠ 실물 모드에서 환경이 저장소를 선택했으면 여기서 펼치지 않는다. 저장소는 첫 실물 턴이 받는다(`turn-real.ts`). 여기서 본보기를 펼치면 저장소가 들어설 자리가 없다.
    //    재생은 실물 턴이 오지 않으니 지금처럼 편다
    const fromRepository = config.mode === "real" && await seedForSession({ id, ...(record.instanceId === undefined ? {} : { instanceId: record.instanceId }) }, config) !== undefined;

    if (!fromRepository && record.instanceId === undefined)
    {
        prepareWorkspace(config.root, id);
    }
    else if (!fromRepository && seatName !== undefined)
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
        ...(config.mode === "real" && recordsTurns() ? { record: openRecorder(header, places, now) } : {}),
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

type InstanceOptions = Pick<StartOptions, "projectId" | "threadId" | "channel" | "title" | "run" | "taskId" | "id" | "work">;

/**
 * 인스턴스로 열 때의 묶음. 그 고용한 에이전트의 컴퓨터를 세우고(멈춰 있으면 이어 쓴다) 에이전트 정의의 지금 버전을 고정한다. 없는 인스턴스면 `undefined` 다.
 *
 * ⚠ 사람이 채널 밖에서 열면 남이 고용한 에이전트 · 그 프로젝트에 없는 에이전트는 없는 인스턴스다(`opensSessionWith`, 보안 리뷰 2026-11-20). 창구는 404 다.
 *    프로젝트의 일하는 세션(`work`, 2026-12-09) · 채널 세션(`channel`)은 채널의 구성원 판정이 먼저 막아 여기서 다시 보지 않는다.
 */
const instanceOptions = async (instanceId: string, config: KernelConfig, options: InstanceOptions): Promise<StartOptions | undefined> =>
{
    const found = await instanceWithDefinition(instanceId, config);

    // ⚠ 보관한 에이전트 정의의 고용한 에이전트는 새 세션을 열지 못한다. 실행되는 세션은 끝까지 간다(`instances.ts` 머리).
    //   게시본으로 고용한 것은 원본과 상관없이 게시본의 그 버전으로 연다(2026-11-23)
    if (found === undefined || found.definition.archived)
    {
        return undefined;
    }

    const { instance, definition } = found;

    const { work, ...rest } = options;

    if (work !== true && rest.threadId === undefined && rest.channel === undefined && !await opensSessionWith(instance, rest.projectId, config))
    {
        return undefined;
    }

    // ⚠ 컴퓨터를 세우지 못해도 세션은 연다. 로컬 어댑터는 홈 폴더를 그대로 쓰므로 일할 자리는 이미 있다
    await startComputer(instanceId, config).catch((error: unknown) => console.error(`[kernel] 고용한 에이전트의 컴퓨터를 세우지 못했어요(${instanceId})`, error));

    return { ...rest, instanceId, ...(definition.agentId === undefined ? {} : { agentId: definition.agentId }), agentVersion: definition.version };
};

/** 인스턴스로 세션을 연다. 그 고용한 에이전트의 컴퓨터를 세우고 에이전트 정의의 지금 버전을 세션에 고정한다. 없는 인스턴스면 `undefined` */
export const startInstanceSession = async (instanceId: string, message: OutgoingMessage, config: KernelConfig, options: InstanceOptions = {}): Promise<StartedSession | undefined> =>
{
    const bound = await instanceOptions(instanceId, config, options);

    return bound === undefined ? undefined : startSession(message, config, bound);
};

/**
 * 인스턴스로 세션을 열기만 하고 턴은 실행하지 않는다. 코디네이터의 채널 세션(10c-5)이 첫 메시지보다 스레드 끝 알림을 먼저 받을 때 쓴다.
 * 머리의 첫 메시지는 비어 있고, 재생은 턴마다 같은 말로 녹화를 찾는다. 없는 인스턴스면 `undefined` 다.
 */
export const openInstanceSession = async (instanceId: string, config: KernelConfig, options: InstanceOptions = {}): Promise<StartedSession | undefined> =>
{
    const bound = await instanceOptions(instanceId, config, options);

    return bound === undefined ? undefined : { id: (await openSession("", config, bound)).id, mode: config.mode };
};

/** `view-only` 는 다른 사람이 만든 프로젝트의 세션이라 보기만 할 수 있다(2026-11-18, `project-control.ts`) */
export type SendResult = "sent" | "queued" | "missing" | "view-only";

/** 세션에 이어 말한다. 실행되는 턴이 있으면 대기열에 세운다. 프로젝트의 세션은 만든 사람만 말한다 */
export const sendMessage = async (id: string, message: OutgoingMessage, config: KernelConfig): Promise<SendResult> =>
{
    const session = await loadSession(id, config);

    if (session === undefined)
    {
        return "missing";
    }

    if (!await controlsSession(id, config))
    {
        return "view-only";
    }

    // ⚠ 끝난 스레드(일하는 세션)에 사람이 새 말을 남기면 다시 연 것으로 본다(10c-5, 2026-12-09 부터 뿌리 메시지 없이 세션에서). 끝나지 않은 세션이면 아무것도 바꾸지 않는다
    if (message.relay === undefined && personOf(config) !== undefined)
    {
        await config.store.reopenSession(config.tenantId, id);
    }

    const prepared = prepare(session, message, config);
    const port = session.mode === "real" ? durablePort() : undefined;

    if (session.turn === undefined && !(port !== undefined && turnOpen(session.events.map((timed) => timed.event))))
    {
        runTurn(session, config, prepared);

        return "sent";
    }

    const item: QueuedItem = { ...prepared, queueId: randomUUID() };
    const queued = {
        kind: "user.queued",
        queueId: item.queueId,
        text: item.text,
        ...(item.options === undefined ? {} : { options: item.options }),
        ...(item.attachments.length === 0 ? {} : { attachments: item.attachments }),
        ...(item.excerpts.length === 0 ? {} : { excerpts: item.excerpts }),
        ...(item.mentions === undefined ? {} : { mentions: item.mentions }),
        ...(item.relay === undefined ? {} : { relay: item.relay }),
        ...(item.by === undefined ? {} : { by: item.by }),
        ...(item.inbound === undefined ? {} : { inbound: item.inbound }),
        ...(item.comment === undefined ? {} : { comment: item.comment }),
        ...(item.wake === true ? { wake: true as const } : {}),
        ...(item.trigger === undefined ? {} : { trigger: item.trigger }),
        ...(item.workflow === undefined ? {} : { workflow: item.workflow }),
    } as const;

    // ⚠ 워크플로가 실행되는 턴의 대기열은 DB 에 있다. 끝난 턴의 정리(`settleTurn`)가 꺼낸다
    if (port !== undefined)
    {
        await queueRemote(session, config, port, item, queued);

        return "queued";
    }

    session.queue.push(item);
    contextOf(session, item.text, new AbortController().signal).emit(queued);

    return "queued";
};
