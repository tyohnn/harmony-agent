import type { Decision, SessionEvent } from "./events";

/**
 * 사건을 화면 상태로 접는다. 창은 받은 사건을 차례대로 이 함수에 넣고, 나온 상태만 그린다.
 *
 * ⚠ **순수 함수다.** 같은 사건을 같은 차례로 넣으면 늘 같은 상태가 나온다. 그래서 녹취 하나로 화면의 모든 갈래를
 *    브라우저 없이 잴 수 있다.
 * ⚠ 하위 에이전트의 메시지는 아직 그리지 않는다. 커널이 최상위 대화의 사건만 낸다.
 * ⚠ **`session.finished` 는 한 차례의 끝이다.** 사람이 이어 말하면(`user.said`) 세션이 다시 돌고, 지난 차례의 실패 까닭은 지운다.
 *    결과(`result`)는 마지막 차례의 것이다.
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
    | { readonly kind: "said"; readonly id: string; readonly text: string }
    | { readonly kind: "replied"; readonly id: string; readonly text: string; readonly streaming: boolean }
    | { readonly kind: "calls"; readonly id: string; readonly calls: ReadonlyArray<Call> }
    | {
        readonly kind: "approval";
        readonly id: string;
        readonly requestId: string;
        readonly toolUseId: string;
        readonly toolName: string;
        readonly input: Readonly<Record<string, unknown>>;
        readonly decision?: Decision;
    };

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

export interface SessionView
{
    readonly status: SessionStatus;
    readonly sessionId?: string;
    readonly model?: string;
    readonly turns: ReadonlyArray<Turn>;
    readonly hooks: ReadonlyArray<string>;
    readonly result?: SessionResult;
    readonly error?: string;
}

export const initialView: SessionView = { status: "starting", turns: [], hooks: [] };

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

export const reduce = (view: SessionView, event: SessionEvent): SessionView =>
{
    switch (event.kind)
    {
        case "session.started":
            return { ...view, status: "running", sessionId: event.sessionId, model: event.model };
        case "user.said":
        {
            const { error: _error, ...rest } = view;

            return {
                ...rest,
                status: view.status === "starting" ? "starting" : "running",
                turns: [...view.turns, { kind: "said", id: `said:${view.turns.length}`, text: event.text }],
            };
        }
        case "assistant.delta":
            return streamed(view, event);
        case "assistant.text":
            return completed(view, event);
        case "tool.called":
            return called(view, { id: event.toolUseId, name: event.name, input: event.input, status: "running" });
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
            };

            return { ...asked, status: "waiting", turns: [...asked.turns, turn] };
        }
        case "permission.answered":
        {
            const approval = view.turns.find((turn) => turn.kind === "approval" && turn.requestId === event.requestId);
            const decided = mapTurns(view, (turn) => (turn.kind === "approval" && turn.requestId === event.requestId
                ? { ...turn, decision: event.decision }
                : turn));
            const next = approval === undefined || approval.kind !== "approval"
                ? decided
                : setCall(decided, approval.toolUseId, (call) => ({ ...call, status: event.decision === "allow" ? "running" : "rejected" }));

            return { ...next, status: "running" };
        }
        case "hook":
            return { ...view, hooks: [...view.hooks, event.name] };
        case "sdk.other":
            return view;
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
