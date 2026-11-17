import { describe, expect, it } from "vitest";

import { frameUpdates, initialMessages, type FrameSnapshot } from "./frameSync";

const result = { content: [{ type: "text", text: "만들었어요" }], structuredContent: { cards: [] }, _meta: { size: 1 } };
const shown: FrameSnapshot = { theme: "dark", place: "inline", maxHeight: 560, state: { cards: [{ id: "c1", done: false }] }, input: { title: "우유 사기" }, inputPartial: false, result };
const pending: FrameSnapshot = { ...shown, input: { title: "우" }, inputPartial: true, result: undefined };

describe("떠 있는 화면에 바뀐 값 알리기", () =>
{
    it("새 이벤트로 화면 상태가 새 객체가 되어도 값이 같으면 아무것도 보내지 않는다. 화면을 다시 로드하지 않는다", () =>
    {
        expect(frameUpdates(shown, { ...shown, state: { cards: [{ id: "c1", done: false }] }, result: { ...result } }, true)).toEqual([]);
    });

    it("저장한 화면 상태가 바뀌면 window.openai 에 widgetState 만 알린다", () =>
    {
        const next = { ...shown, state: { cards: [{ id: "c1", done: true }] } };

        expect(frameUpdates(shown, next, true)).toEqual([{ jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { widgetState: next.state } } }]);
    });

    it("테마나 표시 방식이 바뀌면 window.openai 와, 초기화를 마친 MCP Apps 화면에 host-context-changed 로 알린다", () =>
    {
        expect(frameUpdates(shown, { ...shown, theme: "light", place: "fullscreen" }, true)).toEqual([
            { jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { theme: "light", displayMode: "fullscreen" } } },
            { jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { theme: "light", displayMode: "fullscreen" } },
        ]);
    });

    it("크게 본 화면이 받은 높이가 바뀌면 window.openai 에 maxHeight 를, MCP Apps 화면에 containerDimensions 를 알린다", () =>
    {
        expect(frameUpdates(shown, { ...shown, place: "fullscreen", maxHeight: 720 }, true)).toEqual([
            { jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { displayMode: "fullscreen", maxHeight: 720 } } },
            { jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { displayMode: "fullscreen", containerDimensions: { maxHeight: 720 } } },
        ]);
    });

    it("사이드 패널과 크게 보기 사이를 옮기면 displayMode 는 넣지 않고 containerDimensions 만 host-context-changed 로 보낸다 — 앱이 받는 방식은 바뀌지 않았다", () =>
    {
        const panel: FrameSnapshot = { ...shown, place: "panel", width: 520, maxHeight: 700 };

        expect(frameUpdates({ ...shown, place: "fullscreen", maxHeight: 700 }, panel, true)).toEqual([
            { jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { containerDimensions: { width: 520, height: 700 } } },
        ]);
        expect(frameUpdates(panel, { ...panel, width: 600 }, true)).toEqual([
            { jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { containerDimensions: { width: 600, height: 700 } } },
        ]);
    });

    it("초기화를 마치지 않은 화면에는 MCP Apps 알림을 보내지 않는다", () =>
    {
        expect(frameUpdates(shown, { ...shown, theme: "light" }, false)).toEqual([
            { jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { theme: "light" } } },
        ]);
    });
});

describe("답을 기다리는 화면", () =>
{
    it("초기화를 마치면 넣은 값을 보낸다. 쓰는 중이면 tool-input-partial, 다 왔으면 tool-input 이고 답과 취소가 그 뒤에 선다", () =>
    {
        expect(initialMessages(pending)).toEqual([{ jsonrpc: "2.0", method: "ui/notifications/tool-input-partial", params: { arguments: { title: "우" } } }]);
        expect(initialMessages(shown).map((message) => (message as { method: string }).method)).toEqual(["ui/notifications/tool-input", "ui/notifications/tool-result"]);
        expect(initialMessages({ ...shown, result: undefined, cancelled: "turn interrupted" }).map((message) => (message as { method: string }).method)).toEqual(["ui/notifications/tool-input", "ui/notifications/tool-cancelled"]);
    });

    it("넣은 값이 흐르는 동안은 tool-input-partial 을, 다 오면 tool-input 을 한 번 보내고 window.openai 의 toolInput 도 바꾼다", () =>
    {
        const more = { ...pending, input: { title: "우유" } };
        const done = { ...pending, input: { title: "우유 사기" }, inputPartial: false };

        expect(frameUpdates(pending, more, true)).toEqual([
            { jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { toolInput: { title: "우유" } } } },
            { jsonrpc: "2.0", method: "ui/notifications/tool-input-partial", params: { arguments: { title: "우유" } } },
        ]);
        expect(frameUpdates(more, done, true).at(-1)).toEqual({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: { title: "우유 사기" } } });
        expect(frameUpdates(done, done, true)).toEqual([]);
    });

    it("답이 오면 tool-result 와 window.openai 의 toolOutput · toolResponseMetadata 를 보낸다", () =>
    {
        const waiting = { ...shown, result: undefined };

        expect(frameUpdates(waiting, shown, true)).toEqual([
            { jsonrpc: "2.0", method: "openai/set_globals", params: { globals: { toolOutput: { cards: [] }, toolResponseMetadata: { size: 1 } } } },
            { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: result },
        ]);
    });

    it("기다리던 도구가 끝나지 못하면 tool-cancelled 를 한 번 보낸다", () =>
    {
        const waiting = { ...shown, result: undefined };
        const cancelled = { ...waiting, cancelled: "tool call failed" };

        expect(frameUpdates(waiting, cancelled, true)).toEqual([{ jsonrpc: "2.0", method: "ui/notifications/tool-cancelled", params: { reason: "tool call failed" } }]);
        expect(frameUpdates(cancelled, cancelled, true)).toEqual([]);
    });
});
