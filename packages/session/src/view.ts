import type { Attachment, ChangedFile, Decision, SessionEvent, TurnOptions } from "./events";

/**
 * 사건을 화면 상태로 접는다. 창은 받은 사건을 차례대로 이 함수에 넣고, 나온 상태만 그린다.
 *
 * ⚠ **순수 함수다.** 같은 사건을 같은 차례로 넣으면 늘 같은 상태가 나온다. 그래서 녹취 하나로 화면의 모든 갈래를
 *    브라우저 없이 잴 수 있다.
 * ⚠ 하위 에이전트의 메시지는 아직 그리지 않는다. 커널이 최상위 대화의 사건만 낸다.
 * ⚠ **`session.finished` 는 한 차례의 끝이다.** 사람이 이어 말하면(`user.said`) 세션이 다시 돌고, 지난 차례의 실패 까닭은 지운다.
 *    결과(`result`)는 마지막 차례의 것이다.
 * ⚠ 차례를 멈추면(`turn.interrupted`) 세션은 쉬는 상태로 돌아가고 대화에 「멈춤」 알림이 한 줄 선다. 기다리던 승인은 거둔다.
 */
export type CallStatus = "running" | "awaiting_approval" | "succeeded" | "rejected" | "failed";

export interface Call
{
    readonly id: string;
    readonly name: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly status: CallStatus;
    readonly output?: string;
}

export type Turn =
    | {
        readonly kind: "said";
        readonly id: string;
        readonly text: string;
        readonly attachments: ReadonlyArray<Attachment>;
        readonly excerpts: ReadonlyArray<string>;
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
}

/** 에이전트의 할 일(TodoWrite 의 마지막 입력) */
export interface Todo
{
    readonly content: string;
    readonly status: string;
    readonly activeForm?: string;
}

export interface SessionView
{
    readonly status: SessionStatus;
    readonly sessionId?: string;
    readonly model?: string;
    readonly turns: ReadonlyArray<Turn>;
    readonly queue: ReadonlyArray<QueuedMessage>;
    readonly hooks: ReadonlyArray<string>;
    readonly todos: ReadonlyArray<Todo>;
    readonly slashCommands: ReadonlyArray<string>;
    readonly mcpServers: ReadonlyArray<{ readonly name: string; readonly status: string }>;
    /** 사람이 마지막으로 보낸 말에 고른 것. 입력칸이 다음 말의 기본값으로 쓴다 */
    readonly lastOptions?: TurnOptions;
    /** 마지막 모델 호출이 읽은 문맥의 크기 */
    readonly contextTokens?: number;
    readonly result?: SessionResult;
    readonly error?: string;
}

export const initialView: SessionView = { status: "starting", turns: [], queue: [], hooks: [], todos: [], slashCommands: [], mcpServers: [] };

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

const called = (view: SessionView, call: Call): SessionView =>
{
    const last = view.turns.at(-1);

    if (last !== undefined && last.kind === "calls")
    {
        return { ...view, turns: [...view.turns.slice(0, -1), { ...last, calls: [...last.calls, call] }] };
    }

    return { ...view, turns: [...view.turns, { kind: "calls", id: `calls:${call.id}`, calls: [call] }] };
};

const returned = (call: Call, output: string, isError: boolean): Call =>
{
    if (call.status === "rejected")
    {
        return { ...call, output };
    }

    return { ...call, output, status: isError ? "failed" : "succeeded" };
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** TodoWrite 의 입력에서 할 일을 꺼낸다. 모양이 다른 줄은 건너뛴다 */
export const todosOf = (input: Readonly<Record<string, unknown>>): ReadonlyArray<Todo> =>
{
    const todos = input["todos"];

    if (!Array.isArray(todos))
    {
        return [];
    }

    return todos.flatMap((todo): ReadonlyArray<Todo> =>
        isRecord(todo) && typeof todo.content === "string" && typeof todo.status === "string"
            ? [{ content: todo.content, status: todo.status, ...(typeof todo.activeForm === "string" ? { activeForm: todo.activeForm } : {}) }]
            : []);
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
    };

    return {
        ...rest,
        status: view.status === "starting" ? "starting" : "running",
        turns: [...view.turns, turn],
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
                queue: [...view.queue, { queueId: event.queueId, text: event.text, excerpts: event.excerpts ?? [], attachments: event.attachments ?? [] }],
            };
        case "user.unqueued":
            return { ...view, queue: view.queue.filter((queued) => queued.queueId !== event.queueId) };
        case "assistant.delta":
            return streamed(view, event);
        case "assistant.text":
            return completed(view, event);
        case "context.measured":
            return { ...view, contextTokens: event.tokens };
        case "tool.called":
        {
            const next = called(view, { id: event.toolUseId, name: event.name, input: event.input, status: "running" });

            return event.name === "TodoWrite" ? { ...next, todos: todosOf(event.input) } : next;
        }
        case "tool.returned":
            return setCall(view, event.toolUseId, (call) => returned(call, event.output, event.isError));
        case "permission.asked":
        {
            const asked = setCall(view, event.toolUseId, (call) => ({ ...call, status: "awaiting_approval" }));
            const turn: Turn = {
                kind: "approval",
                id: `approval:${event.requestId}`,
                requestId: event.requestId,
                toolUseId: event.toolUseId,
                toolName: event.toolName,
                input: event.input,
                canAlwaysAllow: event.canAlwaysAllow === true,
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
        case "turn.interrupted":
        {
            const withdrawn = view.turns
                .filter((turn) => turn.kind !== "approval" || turn.decision !== undefined)
                .map((turn) => (turn.kind === "calls"
                    ? { ...turn, calls: turn.calls.map((call) => (call.status === "running" || call.status === "awaiting_approval" ? { ...call, status: "failed" as const } : call)) }
                    : turn));

            return { ...view, status: "finished", turns: [...withdrawn, { kind: "notice", id: `notice:${view.turns.length}`, text: "멈췄어요" }] };
        }
        case "session.finished":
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
            return { ...view, status: "failed", error: event.message };
    }
};

export const fold = (events: ReadonlyArray<SessionEvent>): SessionView => events.reduce(reduce, initialView);

/** 사람의 답을 기다리는 물음. 없으면 `undefined` */
export const pendingApproval = (view: SessionView): Extract<Turn, { kind: "approval" }> | undefined =>
    view.turns.find((turn): turn is Extract<Turn, { kind: "approval" }> => turn.kind === "approval" && turn.decision === undefined);

/** 차례가 도는 중인가. 도는 동안 보낸 말은 대기열로 간다 */
export const isBusy = (view: SessionView): boolean => view.status === "starting" || view.status === "running" || view.status === "waiting";
