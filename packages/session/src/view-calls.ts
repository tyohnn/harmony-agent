import type { SessionEvent } from "./events";
import type { AppContext, Call, CallApp, CallWidget, SessionView, Turn } from "./view-state";

/**
 * 화면 상태를 접는 일 가운데 답의 텍스트와 도구 호출 · 앱의 화면을 그 호출에 붙이는 조각. `reduce`(`./view`)만 쓴다.
 */

const replyId = (messageId: string, index: number): string => `${messageId}:${index}`;

export const mapTurns = (view: SessionView, map: (turn: Turn) => Turn): SessionView => ({ ...view, turns: view.turns.map(map) });

export const setCall = (view: SessionView, toolUseId: string, change: (call: Call) => Call): SessionView =>
    mapTurns(view, (turn) => (turn.kind === "calls" && turn.calls.some((call) => call.id === toolUseId)
        ? { ...turn, calls: turn.calls.map((call) => (call.id === toolUseId ? change(call) : call)) }
        : turn));

export const streamed = (view: SessionView, delta: { messageId: string; index: number; text: string }): SessionView =>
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
 * 완성된 텍스트를 그 메시지의 흘러나오던 답에 맞춘다.
 *
 * ⚠ **번호로만 맞추지 않는다.** 흘러나오는 조각의 번호는 API 메시지 안의 블록 턴이고, SDK 가 내는 완성된 메시지는
 *    블록 하나씩 끊어 올 때가 있어 번호가 0 부터 다시 센다. 같은 메시지에서 아직 흐르는 중인 답이 있으면 그 첫째에 맞춘다.
 */
export const completed = (view: SessionView, text: { messageId: string; index: number; text: string }): SessionView =>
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

export const hasCall = (view: SessionView, toolUseId: string): boolean => view.turns.some((turn) => turn.kind === "calls" && turn.calls.some((call) => call.id === toolUseId));

export const called = (view: SessionView, call: Call): SessionView =>
{
    const last = view.turns.at(-1);

    if (last !== undefined && last.kind === "calls")
    {
        return { ...view, turns: [...view.turns.slice(0, -1), { ...last, calls: [...last.calls, call] }] };
    }

    return { ...view, turns: [...view.turns, { kind: "calls", id: `calls:${call.id}`, calls: [call] }] };
};

/** 답을 기다리던 화면을 취소한다. 기다리지 않던 화면은 그대로 둔다 */
export const cancel = (call: Call, reason: string): Call =>
    (call.widget?.pending === true && call.widget.cancelled === undefined ? { ...call, widget: { ...call.widget, cancelled: reason } } : call);

export const returned = (call: Call, output: string, isError: boolean): Call =>
{
    if (call.status === "rejected")
    {
        return cancel({ ...call, output }, "permission denied");
    }

    return isError ? cancel({ ...call, output, status: "failed" }, "tool call failed") : { ...call, output, status: "succeeded" };
};

/**
 * 화면 상태에서 모델에 보낼 것. ChatGPT 의 구조화한 모양(`modelContent` · `privateContent` · `imageIds`)일 때만 있다.
 *
 * ⚠ `privateContent` 는 화면에만 남고 모델에 보내지 않는다. `imageIds` 는 텍스트에 섞지 않고 그림 번호로 둔다. 실물 턴이 그 번호를 이 세션의
 *    파일에서 찾아 그림으로 모델에 보낸다(`packages/kernel` 의 `widgetImages`).
 */
export const modelContentOf = (state: unknown): { readonly text: string; readonly images: ReadonlyArray<string> } =>
{
    if (typeof state !== "object" || state === null)
    {
        return { text: "", images: [] };
    }

    const content = "modelContent" in state ? state.modelContent : undefined;
    const text = content === undefined || content === null ? "" : typeof content === "string" ? content : JSON.stringify(content);
    const images = "imageIds" in state && Array.isArray(state.imageIds) ? state.imageIds.filter((id): id is string => typeof id === "string") : [];

    return { text, images };
};

export const callOf = (view: SessionView, toolUseId: string): Call | undefined =>
    view.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : [])).find((call) => call.id === toolUseId);

/** 문맥 하나를 그 화면 · 출처의 위치에 바꿔 넣는다. 텍스트도 그림도 비면 삭제한다 */
export const withContext = (view: SessionView, context: AppContext): SessionView =>
{
    const others = view.appContext.filter((kept) => kept.toolUseId !== context.toolUseId || kept.source !== context.source);

    return { ...view, appContext: context.text === "" && (context.images ?? []).length === 0 ? others : [...others, context] };
};

/** 앱의 도구를 호출하기 시작했다. 호출이 없으면 세우고, 화면 프레임이 있으면 답을 기다리는 화면을 붙인다 */
export const appCalled = (view: SessionView, event: Extract<SessionEvent, { kind: "app.call" }>): SessionView =>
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
