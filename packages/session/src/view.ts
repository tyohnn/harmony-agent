import type { Attachment, ChangedFile, Decision, Relay, SessionEvent, SpeakerRef, TurnOptions } from "./events";
import { nextTodos, type Todo } from "./tasks";

/**
 * 사건을 화면 상태로 접는다. 창은 받은 사건을 차례대로 이 함수에 넣고, 나온 상태만 그린다.
 *
 * ⚠ **순수 함수다.** 같은 사건을 같은 차례로 넣으면 늘 같은 상태가 나온다. 그래서 녹취 하나로 화면의 모든 갈래를
 *    브라우저 없이 잴 수 있다.
 * ⚠ 하위 에이전트의 사건(`parentToolUseId` 가 있는 것)은 세션의 대화에 넣지 않는다. 그 에이전트의 페이지가 `subagentEvents` 로 따로 접는다.
 * ⚠ **`session.finished` 는 한 차례의 끝이다.** 사람이 이어 말하면(`user.said`) 세션이 다시 돌고, 지난 차례의 실패 까닭은 지운다.
 *    결과(`result`)는 마지막 차례의 것이다.
 * ⚠ 차례를 멈추면(`turn.interrupted`) 세션은 쉬는 상태로 돌아가고 대화에 「멈춤」 알림이 한 줄 선다. 기다리던 승인은 거둔다.
 * ⚠ **앱의 화면(`app.widget`)은 그 도구 호출에 붙는다.** 대화의 줄은 늘지 않고, 도구 호출 묶음이 제 화면을 함께 그린다.
 *    화면이 저장한 상태(`app.state`)도 그 호출의 화면에 붙고, 화면이 붙인 문맥(`app.context`)은 사람이 다음 말을 보낼 때까지 남는다.
 * ⚠ **에이전트가 전한 말(10c-4)은 보낸 에이전트의 이름을 달고 선다.** 말을 전하는 도구가 성공하면 그 호출 뒤에 「팀장에게 전했어요」
 *    한 줄이 선다. 받는 이의 이름은 도구의 답(`to`)에서 읽으므로 녹취를 재생해도 같은 줄이 선다.
 */
export type CallStatus = "running" | "awaiting_approval" | "succeeded" | "rejected" | "failed";

/** 도구 호출에 붙은 앱의 화면. 사건 `app.widget` 의 칸에, 화면이 저장한 상태를 더한 것이다 */
export interface CallWidget
{
    readonly appId: string;
    readonly tool: string;
    readonly resourceUri: string;
    readonly flavor: "mcp-app" | "openai";
    readonly input: Readonly<Record<string, unknown>>;
    readonly result: unknown;
    readonly toolMeta?: unknown;
    readonly state?: unknown;
    /** 답을 기다리는 화면. 도구를 부르기 시작할 때(`app.call`) 서고, `app.widget` 이 오면 지운다 */
    readonly pending?: true;
    /** 기다리던 도구가 끝나지 못한 까닭. 화면에 `ui/notifications/tool-cancelled` 로 알린다 */
    readonly cancelled?: string;
}

/** 앱의 도구 호출. 어느 앱의 어느 도구인지와 그 도구 설명의 `_meta` */
export interface CallApp
{
    readonly appId: string;
    readonly tool: string;
    readonly toolMeta?: unknown;
}

export interface Call
{
    readonly id: string;
    readonly name: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly status: CallStatus;
    readonly output?: string;
    readonly widget?: CallWidget;
    readonly app?: CallApp;
    /** 모델이 아직 넣은 값을 쓰는 중이다(`app.input`). `tool.called` 가 오면 지운다 */
    readonly inputPartial?: true;
}

/**
 * 화면이 붙인 다음 차례의 문맥. 화면과 출처마다 마지막 것 하나다.
 * `source` 가 없으면 `ui/update-model-context` 의 문맥이고, `state` 면 화면 상태의 `modelContent`(ChatGPT)다.
 */
export interface AppContext
{
    readonly appId: string;
    readonly toolUseId: string;
    readonly text: string;
    readonly source?: "state";
}

/** 에이전트가 전한 말의 보낸 이. 사람의 말에는 없다 */
export interface RelayedBy
{
    readonly name: string;
    readonly via: Relay["via"];
}

export type Turn =
    | {
        readonly kind: "said";
        readonly id: string;
        readonly text: string;
        readonly attachments: ReadonlyArray<Attachment>;
        readonly excerpts: ReadonlyArray<string>;
        readonly relay?: RelayedBy;
        /** 창의 사람이 보낸 말이면 그 사람(12b) */
        readonly by?: SpeakerRef;
    }
    | { readonly kind: "replied"; readonly id: string; readonly text: string; readonly streaming: boolean }
    | { readonly kind: "calls"; readonly id: string; readonly calls: ReadonlyArray<Call> }
    | {
        readonly kind: "approval";
        readonly id: string;
        readonly requestId: string;
        readonly toolUseId: string;
        readonly toolName: string;
        readonly input: Readonly<Record<string, unknown>>;
        readonly canAlwaysAllow: boolean;
        readonly decision?: Decision;
        /** 그 차례를 시작한 사람(12b). 이 사람만 답한다. 사람 없이 시작한 차례면 없다 */
        readonly startedBy?: SpeakerRef;
    }
    | { readonly kind: "changes"; readonly id: string; readonly files: ReadonlyArray<ChangedFile>; readonly patch: string }
    | { readonly kind: "notice"; readonly id: string; readonly text: string };

export type SessionStatus = "starting" | "running" | "waiting" | "finished" | "failed";

export interface SessionResult
{
    readonly isError: boolean;
    readonly costUsd: number;
    readonly durationMs: number;
    readonly turns: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
}

/** 대기열의 말. 도는 차례가 끝나면 차례대로 보낸다 */
export interface QueuedMessage
{
    readonly queueId: string;
    readonly text: string;
    readonly excerpts: ReadonlyArray<string>;
    readonly attachments: ReadonlyArray<Attachment>;
    readonly relay?: RelayedBy;
}


export type BackgroundTask = Extract<SessionEvent, { kind: "tasks.background" }>["tasks"][number];

export type ContextUsage = Omit<Extract<SessionEvent, { kind: "context.usage" }>, "kind">;

export interface SessionView
{
    readonly status: SessionStatus;
    readonly sessionId?: string;
    readonly model?: string;
    readonly turns: ReadonlyArray<Turn>;
    readonly queue: ReadonlyArray<QueuedMessage>;
    readonly hooks: ReadonlyArray<string>;
    readonly todos: ReadonlyArray<Todo>;
    /** 살아 있는 백그라운드 작업. SDK 가 목록 전체를 보내 오면 통째로 바꾼다 */
    readonly background: ReadonlyArray<BackgroundTask>;
    readonly slashCommands: ReadonlyArray<string>;
    readonly mcpServers: ReadonlyArray<{ readonly name: string; readonly status: string }>;
    /** 사람이 마지막으로 보낸 말에 고른 것. 입력칸이 다음 말의 기본값으로 쓴다 */
    readonly lastOptions?: TurnOptions;
    /** 마지막 모델 호출이 읽은 문맥의 크기 */
    readonly contextTokens?: number;
    /** 마지막으로 잰 문맥의 항목별 크기. 차례가 끝날 때마다 새로 온다 */
    readonly contextUsage?: ContextUsage;
    /** 앱의 화면이 붙여 두고 아직 보내지 않은 문맥. 사람이 다음 말을 보내면 비운다 */
    readonly appContext: ReadonlyArray<AppContext>;
    readonly result?: SessionResult;
    readonly error?: string;
}

export const initialView: SessionView = { status: "starting", turns: [], queue: [], hooks: [], todos: [], background: [], slashCommands: [], mcpServers: [], appContext: [] };

const replyId = (messageId: string, index: number): string => `${messageId}:${index}`;

const mapTurns = (view: SessionView, map: (turn: Turn) => Turn): SessionView => ({ ...view, turns: view.turns.map(map) });

const setCall = (view: SessionView, toolUseId: string, change: (call: Call) => Call): SessionView =>
    mapTurns(view, (turn) => (turn.kind === "calls" && turn.calls.some((call) => call.id === toolUseId)
        ? { ...turn, calls: turn.calls.map((call) => (call.id === toolUseId ? change(call) : call)) }
        : turn));

const streamed = (view: SessionView, delta: { messageId: string; index: number; text: string }): SessionView =>
{
    const id = replyId(delta.messageId, delta.index);
    const found = view.turns.some((turn) => turn.kind === "replied" && turn.id === id);

    if (!found)
    {
        return { ...view, turns: [...view.turns, { kind: "replied", id, text: delta.text, streaming: true }] };
    }

    return mapTurns(view, (turn) => (turn.kind === "replied" && turn.id === id ? { ...turn, text: turn.text + delta.text } : turn));
};

/**
 * 완성된 글을 그 메시지의 흘러나오던 답에 맞춘다.
 *
 * ⚠ **번호로만 맞추지 않는다.** 흘러나오는 조각의 번호는 API 메시지 안의 블록 차례이고, SDK 가 내는 완성된 메시지는
 *    블록 하나씩 끊어 올 때가 있어 번호가 0 부터 다시 센다. 같은 메시지에서 아직 흐르는 중인 답이 있으면 그 첫째에 맞춘다.
 */
const completed = (view: SessionView, text: { messageId: string; index: number; text: string }): SessionView =>
{
    const exact = replyId(text.messageId, text.index);
    const target = view.turns.find((turn) => turn.kind === "replied" && turn.id === exact)
        ?? view.turns.find((turn) => turn.kind === "replied" && turn.streaming && turn.id.startsWith(`${text.messageId}:`));

    if (target === undefined)
    {
        return { ...view, turns: [...view.turns, { kind: "replied", id: exact, text: text.text, streaming: false }] };
    }

    return mapTurns(view, (turn) => (turn === target ? { ...turn, text: text.text, streaming: false } : turn));
};

const hasCall = (view: SessionView, toolUseId: string): boolean => view.turns.some((turn) => turn.kind === "calls" && turn.calls.some((call) => call.id === toolUseId));

const called = (view: SessionView, call: Call): SessionView =>
{
    const last = view.turns.at(-1);

    if (last !== undefined && last.kind === "calls")
    {
        return { ...view, turns: [...view.turns.slice(0, -1), { ...last, calls: [...last.calls, call] }] };
    }

    return { ...view, turns: [...view.turns, { kind: "calls", id: `calls:${call.id}`, calls: [call] }] };
};

/** 답을 기다리던 화면을 취소한다. 기다리지 않던 화면은 그대로 둔다 */
const cancel = (call: Call, reason: string): Call =>
    (call.widget?.pending === true && call.widget.cancelled === undefined ? { ...call, widget: { ...call.widget, cancelled: reason } } : call);

const returned = (call: Call, output: string, isError: boolean): Call =>
{
    if (call.status === "rejected")
    {
        return cancel({ ...call, output }, "permission denied");
    }

    return isError ? cancel({ ...call, output, status: "failed" }, "tool call failed") : { ...call, output, status: "succeeded" };
};

/** 화면 상태에서 모델에 보낼 글. ChatGPT 의 모양(`modelContent` · `privateContent` · `imageIds`)일 때만 있다 */
const modelContentOf = (state: unknown): string | undefined =>
{
    if (typeof state !== "object" || state === null || !("modelContent" in state) || state.modelContent === undefined || state.modelContent === null)
    {
        return undefined;
    }

    const content = state.modelContent;
    const text = typeof content === "string" ? content : JSON.stringify(content);
    const images = "imageIds" in state && Array.isArray(state.imageIds) ? state.imageIds.filter((id): id is string => typeof id === "string") : [];

    return images.length === 0 ? text : `${text}\nimageIds: ${images.join(", ")}`;
};

const callOf = (view: SessionView, toolUseId: string): Call | undefined =>
    view.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : [])).find((call) => call.id === toolUseId);

/** 문맥 하나를 그 화면 · 출처의 자리에 바꿔 넣는다. 글이 비면 지운다 */
const withContext = (view: SessionView, context: AppContext): SessionView =>
{
    const others = view.appContext.filter((kept) => kept.toolUseId !== context.toolUseId || kept.source !== context.source);

    return { ...view, appContext: context.text === "" ? others : [...others, context] };
};

/** 앱의 도구를 부르기 시작했다. 호출이 없으면 세우고, 화면 틀이 있으면 답을 기다리는 화면을 붙인다 */
const appCalled = (view: SessionView, event: Extract<SessionEvent, { kind: "app.call" }>): SessionView =>
{
    const app: CallApp = { appId: event.appId, tool: event.tool, ...(event.toolMeta === undefined ? {} : { toolMeta: event.toolMeta }) };
    const base = hasCall(view, event.toolUseId) ? view : called(view, { id: event.toolUseId, name: event.tool, input: {}, status: "running", inputPartial: true });

    return setCall(base, event.toolUseId, (call) =>
    {
        const pending: CallWidget | undefined = event.resourceUri === undefined || event.flavor === undefined || call.widget !== undefined
            ? call.widget
            : { appId: event.appId, tool: event.tool, resourceUri: event.resourceUri, flavor: event.flavor, input: call.input, result: undefined, pending: true, ...(event.toolMeta === undefined ? {} : { toolMeta: event.toolMeta }) };

        return { ...call, app, ...(pending === undefined ? {} : { widget: pending }) };
    });
};

const relayedBy = (relay: Relay | undefined): { readonly relay?: RelayedBy } => (relay === undefined ? {} : { relay: { name: relay.from.name, via: relay.via } });

/** 말을 전하는 시스템 도구. 성공하면 받는 이의 이름(`to`)을 답에 싣는다 */
const RELAY_TOOLS: ReadonlySet<string> = new Set(["mcp__os__coordinator_send", "mcp__os__thread_send"]);

/** 말을 전하는 도구의 답에서 받는 이의 이름을 읽는다. 읽지 못하면 `undefined` 다 */
const relayedTo = (output: string): string | undefined =>
{
    try
    {
        const parsed: unknown = JSON.parse(output);

        return typeof parsed === "object" && parsed !== null && "to" in parsed && typeof parsed.to === "string" && parsed.to !== "" ? parsed.to : undefined;
    }
    catch
    {
        return undefined;
    }
};

/** 말을 전하는 도구가 성공했으면 그 호출 뒤에 한 줄을 세운다 */
const relayNotice = (view: SessionView, event: Extract<SessionEvent, { kind: "tool.returned" }>): SessionView =>
{
    const call = callOf(view, event.toolUseId);

    if (event.isError || call === undefined || call.status !== "succeeded" || !RELAY_TOOLS.has(call.name))
    {
        return view;
    }

    const to = relayedTo(event.output);

    return { ...view, turns: [...view.turns, { kind: "notice", id: `relayed:${event.toolUseId}`, text: to === undefined ? "말을 전했어요" : `${to}에게 전했어요` }] };
};

const said = (view: SessionView, event: Extract<SessionEvent, { kind: "user.said" }>): SessionView =>
{
    const { error: _error, ...rest } = view;
    const turn: Turn = {
        kind: "said",
        id: `said:${view.turns.length}`,
        text: event.text,
        attachments: event.attachments ?? [],
        excerpts: event.excerpts ?? [],
        ...relayedBy(event.relay),
        ...(event.by === undefined ? {} : { by: event.by }),
    };

    return {
        ...rest,
        status: view.status === "starting" ? "starting" : "running",
        turns: [...view.turns, turn],
        appContext: [],
        queue: event.queueId === undefined ? view.queue : view.queue.filter((queued) => queued.queueId !== event.queueId),
        ...(event.options === undefined ? {} : { lastOptions: event.options }),
    };
};

const answered = (view: SessionView, requestId: string, decision: Decision): SessionView =>
{
    const approval = view.turns.find((turn) => turn.kind === "approval" && turn.requestId === requestId);
    const decided = mapTurns(view, (turn) => (turn.kind === "approval" && turn.requestId === requestId ? { ...turn, decision } : turn));
    const next = approval === undefined || approval.kind !== "approval"
        ? decided
        : setCall(decided, approval.toolUseId, (call) => ({ ...call, status: decision === "deny" ? "rejected" : "running" }));

    return { ...next, status: "running" };
};

export const reduce = (view: SessionView, event: SessionEvent): SessionView =>
{
    // ⚠ 하위 에이전트의 사건은 이 세션의 대화에 넣지 않는다. 그 에이전트의 페이지가 `subagentEvents` 로 따로 접는다
    if ("parentToolUseId" in event && event.parentToolUseId !== undefined)
    {
        return view;
    }

    switch (event.kind)
    {
        case "session.started":
            return {
                ...view,
                status: "running",
                sessionId: event.sessionId,
                model: event.model,
                ...(event.slashCommands === undefined ? {} : { slashCommands: event.slashCommands }),
                ...(event.mcpServers === undefined ? {} : { mcpServers: event.mcpServers }),
            };
        case "user.said":
            return said(view, event);
        case "user.queued":
            return {
                ...view,
                queue: [...view.queue, { queueId: event.queueId, text: event.text, excerpts: event.excerpts ?? [], attachments: event.attachments ?? [], ...relayedBy(event.relay) }],
            };
        case "user.unqueued":
            return { ...view, queue: view.queue.filter((queued) => queued.queueId !== event.queueId) };
        case "assistant.delta":
            return streamed(view, event);
        case "assistant.text":
            return completed(view, event);
        case "context.measured":
            return { ...view, contextTokens: event.tokens };
        case "context.usage":
        {
            const { kind: _kind, ...usage } = event;

            return { ...view, contextUsage: usage };
        }
        case "tasks.background":
            return { ...view, background: event.tasks };
        case "memory.written":
            return { ...view, turns: [...view.turns, { kind: "notice", id: `memory:${view.turns.length}`, text: `메모리에 적었어요 · ${event.paths.join(", ")}` }] };
        case "channel.briefed":
            return { ...view, turns: [...view.turns, { kind: "notice", id: `briefed:${view.turns.length}`, text: event.mode === "delta" ? "스레드에 새로 온 말을 함께 보냈어요" : "채널 브리핑을 함께 보냈어요" }] };
        case "tool.called":
        {
            // ⚠ 앱의 도구는 `app.call` 이 호출을 먼저 세웠을 수 있다. 그때는 같은 호출을 완성된 넣은 값으로 바꾼다
            const next = hasCall(view, event.toolUseId)
                ? setCall(view, event.toolUseId, ({ inputPartial: _partial, ...call }) => ({
                    ...call,
                    name: event.name,
                    input: event.input,
                    ...(call.widget?.pending === true ? { widget: { ...call.widget, input: event.input } } : {}),
                }))
                : called(view, { id: event.toolUseId, name: event.name, input: event.input, status: "running" });

            return { ...next, todos: nextTodos(view.todos, event.name, event.input) };
        }
        case "tool.returned":
            return relayNotice(setCall(view, event.toolUseId, (call) => returned(call, event.output, event.isError)), event);
        case "permission.asked":
        {
            const asked = setCall(view, event.toolUseId, (call) => ({ ...call, status: "awaiting_approval" }));
            const opening = [...view.turns].reverse().find((each) => each.kind === "said");
            const startedBy = opening?.kind === "said" ? opening.by : undefined;
            const turn: Turn = {
                kind: "approval",
                id: `approval:${event.requestId}`,
                requestId: event.requestId,
                toolUseId: event.toolUseId,
                toolName: event.toolName,
                input: event.input,
                canAlwaysAllow: event.canAlwaysAllow === true,
                ...(startedBy === undefined ? {} : { startedBy }),
            };

            return { ...asked, status: "waiting", turns: [...asked.turns, turn] };
        }
        case "permission.answered":
            return answered(view, event.requestId, event.decision);
        case "hook":
            return { ...view, hooks: [...view.hooks, event.name] };
        case "sdk.other":
            return view;
        case "files.changed":
            return event.files.length === 0
                ? view
                : { ...view, turns: [...view.turns, { kind: "changes", id: `changes:${view.turns.length}`, files: event.files, patch: event.patch }] };
        case "app.widget":
        {
            const { kind: _kind, toolUseId, ...widget } = event;

            return setCall(view, toolUseId, (call) => ({ ...call, widget: { ...widget, ...(call.widget?.state === undefined ? {} : { state: call.widget.state }) } }));
        }
        case "app.state":
        {
            const stored = setCall(view, event.toolUseId, (call) => (call.widget === undefined ? call : { ...call, widget: { ...call.widget, state: event.state } }));
            const appId = callOf(view, event.toolUseId)?.widget?.appId;

            return appId === undefined ? stored : withContext(stored, { appId, toolUseId: event.toolUseId, source: "state", text: modelContentOf(event.state) ?? "" });
        }
        case "app.context":
            return withContext(view, { appId: event.appId, toolUseId: event.toolUseId, text: event.text });
        case "app.call":
            return appCalled(view, event);
        case "app.input":
            return setCall(view, event.toolUseId, (call) => (call.inputPartial !== true
                ? call
                : { ...call, input: event.arguments, ...(call.widget?.pending === true ? { widget: { ...call.widget, input: event.arguments } } : {}) }));
        case "app.file":
            return view;
        case "turn.interrupted":
        {
            const withdrawn = view.turns
                .filter((turn) => turn.kind !== "approval" || turn.decision !== undefined)
                .map((turn) => (turn.kind === "calls"
                    ? { ...turn, calls: turn.calls.map((call) => (call.status === "running" || call.status === "awaiting_approval" ? cancel({ ...call, status: "failed" as const }, "turn interrupted") : call)) }
                    : turn));

            return { ...view, status: "finished", background: [], turns: [...withdrawn, { kind: "notice", id: `notice:${view.turns.length}`, text: "멈췄어요" }] };
        }
        case "session.finished":
            // ⚠ 백그라운드 작업은 비우지 않는다. SDK 는 작업이 남으면 답을 끝낸 뒤에도 흐름을 열어 두고, 작업이 끝나면 빈 목록을
            //    보낸 뒤 다시 깨어 답한다(2026-11-05 녹취). 그 다음 `session.finished` 의 비용은 같은 흐름의 누계다
            return {
                ...view,
                status: event.isError ? "failed" : "finished",
                result: {
                    isError: event.isError,
                    costUsd: event.costUsd,
                    durationMs: event.durationMs,
                    turns: event.turns,
                    inputTokens: event.usage.input + event.usage.cacheRead + event.usage.cacheWrite,
                    outputTokens: event.usage.output,
                },
            };
        case "session.failed":
            return { ...view, status: "failed", background: [], error: event.message };
    }
};

export const fold = (events: ReadonlyArray<SessionEvent>): SessionView => events.reduce(reduce, initialView);

/** 사람의 답을 기다리는 물음. 없으면 `undefined` */
export const pendingApproval = (view: SessionView): Extract<Turn, { kind: "approval" }> | undefined =>
    view.turns.find((turn): turn is Extract<Turn, { kind: "approval" }> => turn.kind === "approval" && turn.decision === undefined);

/** 차례가 도는 중인가. 도는 동안 보낸 말은 대기열로 간다 */
export const isBusy = (view: SessionView): boolean => view.status === "starting" || view.status === "running" || view.status === "waiting";
