import { describe, expect, it } from "vitest";

import { frameUpdates, type FrameSnapshot } from "./frameSync";

const shown: FrameSnapshot = { theme: "dark", displayMode: "inline", state: { cards: [{ id: "c1", done: false }] } };

describe("떠 있는 화면에 바뀐 값 알리기", () =>
{
    it("새 사건으로 화면 상태가 새 객체가 되어도 값이 같으면 아무것도 보내지 않는다. 화면을 다시 띄우지 않는다", () =>
    {
        expect(frameUpdates(shown, { ...shown, state: { cards: [{ id: "c1", done: false }] } }, true)).toEqual([]);
    });

    it("저장한 화면 상태가 바뀌면 window.openai 에 widgetState 만 알린다", () =>
    {
        const next = { ...shown, state: { cards: [{ id: "c1", done: true }] } };

        expect(frameUpdates(shown, next, true)).toEqual([{ jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { widgetState: next.state } } }]);
    });

    it("테마나 표시 방식이 바뀌면 window.openai 와, 초기화를 마친 MCP Apps 화면에 host-context-changed 로 알린다", () =>
    {
        expect(frameUpdates(shown, { ...shown, theme: "light", displayMode: "fullscreen" }, true)).toEqual([
            { jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { theme: "light", displayMode: "fullscreen", view: { mode: "modal" } } } },
            { jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { theme: "light", displayMode: "fullscreen" } },
        ]);
    });

    it("초기화를 마치지 않은 화면에는 MCP Apps 알림을 보내지 않는다", () =>
    {
        expect(frameUpdates(shown, { ...shown, theme: "light" }, false)).toEqual([
            { jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { theme: "light" } } },
        ]);
    });
});
