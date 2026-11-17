import { containerDimensionsOf, contextChanged, displayModeOf, setGlobals, toolCancelled, toolInput, toolInputPartial, toolResult, type WidgetPlace } from "@os-playground/apps";

/**
 * 떠 있는 화면에 바뀐 값을 알리는 규칙. 화면의 문서는 한 번만 짓고, 그 뒤에 바뀐 값은 메시지로 보낸다.
 *
 * ⚠ **문서를 다시 지으면 iframe 이 다시 로드된다.** 화면 안의 포커스와 저장하지 않은 상태가 사라진다. 그래서 새 이벤트로 대화를
 *    다시 접어 화면의 객체가 새로 서도, 값이 같으면 아무것도 보내지 않는다.
 * ⚠ `window.openai` 흉내에는 `openai/set_globals` 로, MCP Apps 화면에는 `ui/notifications/host-context-changed` 와 도구 알림으로
 *    알린다. MCP Apps 알림은 화면이 `ui/notifications/initialized` 를 보낸 뒤에만 보낸다(명세).
 * ⚠ **화면은 도구의 답을 기다리지 않고 선다(7b).** 넣은 값이 아직 흐르면 `tool-input-partial`, 다 오면 `tool-input` 을 한 번, 답이
 *    오면 `tool-result` 를, 끝나지 못하면 `tool-cancelled` 를 보낸다. 명세의 턴(partial → input → result | cancelled)을 지킨다.
 * ⚠ 화면 상태는 MCP Apps 에 없는 값이라 `window.openai` 에만 알린다.
 * ⚠ **앱에게는 위치가 아니라 표시 방식을 알린다.** 사이드 패널과 크게 보기는 둘 다 `fullscreen` 이라, 그 사이를 옮기면 칸의 크기(`containerDimensions`)만 보낸다.
 */
export interface FrameSnapshot
{
    readonly theme: "light" | "dark";
    /** 사람이 보는 위치. 앱에게는 그 위치의 표시 방식(`displayModeOf`)으로 알린다 */
    readonly place: WidgetPlace;
    /** 화면이 받는 높이(`window.openai.maxHeight` · MCP Apps 의 `containerDimensions`) */
    readonly maxHeight: number;
    /** 사이드 패널의 너비. 사이드 패널에서만 넣는다 */
    readonly width?: number;
    readonly state: unknown;
    readonly input: Readonly<Record<string, unknown>>;
    /** 모델이 아직 넣은 값을 쓰는 중이다 */
    readonly inputPartial: boolean;
    /** 도구의 답(세션의 키를 더한 것). 기다리는 동안은 없다 */
    readonly result?: Readonly<Record<string, unknown>>;
    readonly cancelled?: string;
}

/** 두 값이 JSON 으로 같은가. 화면 상태는 DB 를 지나 JSON 으로 돌아오므로 이 비교로 충분하다 */
export const sameJson = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

/** 화면이 초기화를 마쳤을 때 보내는 도구 알림. 넣은 값(쓰는 중이면 partial) · 답 · 취소의 턴이다 */
export const initialMessages = (snapshot: FrameSnapshot): ReadonlyArray<unknown> => [
    snapshot.inputPartial ? toolInputPartial(snapshot.input) : toolInput(snapshot.input),
    ...(snapshot.result === undefined ? [] : [toolResult(snapshot.result)]),
    ...(snapshot.cancelled === undefined ? [] : [toolCancelled(snapshot.cancelled)]),
];

/** MCP Apps 화면에 보낼 도구 알림. 초기화를 마친 뒤의 바뀐 값만 본다 */
const toolUpdates = (shown: FrameSnapshot, next: FrameSnapshot): ReadonlyArray<unknown> =>
{
    const input = shown.inputPartial && next.inputPartial && !sameJson(shown.input, next.input)
        ? [toolInputPartial(next.input)]
        : shown.inputPartial && !next.inputPartial ? [toolInput(next.input)] : [];

    return [
        ...input,
        ...(shown.result === undefined && next.result !== undefined ? [toolResult(next.result)] : []),
        ...(shown.cancelled === undefined && next.cancelled !== undefined ? [toolCancelled(next.cancelled)] : []),
    ];
};

/** 화면에 보낼 메시지. 바뀐 값이 없으면 빈 목록이다 */
export const frameUpdates = (shown: FrameSnapshot, next: FrameSnapshot, initialized: boolean): ReadonlyArray<unknown> =>
{
    const globals: Record<string, unknown> = {};
    const context: Record<string, unknown> = {};

    if (shown.theme !== next.theme)
    {
        globals.theme = next.theme;
        context.theme = next.theme;
    }

    if (displayModeOf(shown.place) !== displayModeOf(next.place))
    {
        globals.displayMode = displayModeOf(next.place);
        context.displayMode = displayModeOf(next.place);
    }

    if (shown.maxHeight !== next.maxHeight)
    {
        globals.maxHeight = next.maxHeight;
    }

    const container = containerDimensionsOf(next.place, { height: next.maxHeight, ...(next.width === undefined ? {} : { width: next.width }) });

    if (!sameJson(containerDimensionsOf(shown.place, { height: shown.maxHeight, ...(shown.width === undefined ? {} : { width: shown.width }) }), container))
    {
        context.containerDimensions = container;
    }

    if (!sameJson(shown.state, next.state))
    {
        globals.widgetState = next.state ?? null;
    }

    if (!sameJson(shown.input, next.input))
    {
        globals.toolInput = next.input;
    }

    if (next.result !== undefined && !sameJson(shown.result, next.result))
    {
        globals.toolOutput = next.result.structuredContent ?? null;
        globals.toolResponseMetadata = next.result._meta ?? null;
    }

    return [
        ...(Object.keys(globals).length === 0 ? [] : [setGlobals(globals)]),
        ...(Object.keys(context).length === 0 || !initialized ? [] : [contextChanged(context)]),
        ...(initialized ? toolUpdates(shown, next) : []),
    ];
};
