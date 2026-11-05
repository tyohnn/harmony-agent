import { contextChanged, setGlobals, type DisplayMode } from "@os-playground/apps";

/**
 * 떠 있는 화면에 바뀐 값을 알리는 규칙. 화면의 문서(`srcdoc`)는 한 번만 짓고, 그 뒤에 바뀐 값은 메시지로 보낸다.
 *
 * ⚠ **문서를 다시 지으면 iframe 이 다시 뜬다.** 화면 안의 포커스와 저장하지 않은 상태가 사라진다. 그래서 새 사건으로 대화를
 *    다시 접어 화면의 객체가 새로 서도, 값이 같으면 아무것도 보내지 않는다.
 * ⚠ `window.openai` 흉내에는 `openai/set_globals` 로, MCP Apps 화면에는 `ui/notifications/host-context-changed` 로 알린다.
 *    MCP Apps 알림은 화면이 `ui/notifications/initialized` 를 보낸 뒤에만 보낸다(명세).
 * ⚠ 화면 상태는 MCP Apps 에 없는 값이라 `window.openai` 에만 알린다.
 */
export interface FrameSnapshot
{
    readonly theme: "light" | "dark";
    readonly displayMode: DisplayMode;
    readonly state: unknown;
}

/** 두 값이 JSON 으로 같은가. 화면 상태는 장부를 지나 JSON 으로 돌아오므로 이 비교로 충분하다 */
export const sameJson = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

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

    if (shown.displayMode !== next.displayMode)
    {
        globals.displayMode = next.displayMode;
        globals.view = { mode: next.displayMode === "inline" ? "inline" : "modal" };
        context.displayMode = next.displayMode;
    }

    if (!sameJson(shown.state, next.state))
    {
        globals.widgetState = next.state ?? null;
    }

    return [
        ...(Object.keys(globals).length === 0 ? [] : [setGlobals(globals)]),
        ...(Object.keys(context).length === 0 || !initialized ? [] : [contextChanged(context)]),
    ];
};
