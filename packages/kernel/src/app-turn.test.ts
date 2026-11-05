import type { SessionEvent } from "@os-playground/session";
import { describe, expect, it } from "vitest";

import { callResultOf, widgetWatcher, withAppContext } from "./app-turn";

const template = {
    appId: "sample-todo",
    tool: { name: "add_card", meta: { ui: { resourceUri: "ui://sample-todo/board.html" } } },
    template: { uri: "ui://sample-todo/board.html", flavor: "mcp-app" as const },
};

const called: SessionEvent = { kind: "tool.called", toolUseId: "t1", name: "mcp__sample-todo__add_card", input: { title: "우유 사기" } };
const response = { content: [{ type: "text", text: "만들었어요" }], structuredContent: { cards: [{ id: "c1" }] }, _meta: { size: 1 } };
const hook: SessionEvent = { kind: "hook", name: "PostToolUse", input: { tool_use_id: "t1", tool_name: "mcp__sample-todo__add_card", tool_response: response } };
const returned: SessionEvent = { kind: "tool.returned", toolUseId: "t1", output: "만들었어요", isError: false };

describe("실물 차례의 앱 화면", () =>
{
    it("훅의 tool_response 가 CallToolResult 모양이면 그대로 쓴다", () =>
    {
        expect(callResultOf(response, "만들었어요")).toEqual(response);
    });

    it("structuredContent 가 없으면 글 블록에서 JSON 객체를 찾아 쓴다", () =>
    {
        expect(callResultOf([{ type: "text", text: "만들었어요" }, { type: "text", text: "{\"cards\":[]}" }], "")).toEqual({ content: [{ type: "text", text: "만들었어요" }, { type: "text", text: "{\"cards\":[]}" }], structuredContent: { cards: [] } });
        expect(callResultOf(undefined, "그냥 글")).toEqual({ content: [{ type: "text", text: "그냥 글" }] });
    });

    it("화면 틀이 있는 앱의 도구가 답하면 훅의 답을 담은 app.widget 을 한 번 낸다", () =>
    {
        const watch = widgetWatcher(new Map([["mcp__sample-todo__add_card", template]]));
        const out = [called, hook, returned, returned].flatMap((event) => watch(event));

        expect(out).toEqual([{
            kind: "app.widget",
            appId: "sample-todo",
            toolUseId: "t1",
            tool: "add_card",
            resourceUri: "ui://sample-todo/board.html",
            flavor: "mcp-app",
            input: { title: "우유 사기" },
            result: response,
            toolMeta: { ui: { resourceUri: "ui://sample-todo/board.html" } },
        }]);
    });

    it("훅이 오지 않아도 도구 결과의 글로 화면을 세우고, 실패한 호출과 틀 없는 도구에는 세우지 않는다", () =>
    {
        const watch = widgetWatcher(new Map([["mcp__sample-todo__add_card", template]]));

        expect(watch(called)).toEqual([]);
        expect(watch(returned)).toMatchObject([{ kind: "app.widget", result: { content: [{ type: "text", text: "만들었어요" }] } }]);

        const failing = widgetWatcher(new Map([["mcp__sample-todo__add_card", template]]));

        failing(called);
        expect(failing({ ...returned, isError: true })).toEqual([]);
        expect(widgetWatcher(new Map())(called)).toEqual([]);
    });

    it("화면이 붙인 문맥은 모델에 보낼 글 앞에 앱마다 붙는다", () =>
    {
        expect(withAppContext("다음은?", [{ appId: "sample-todo", toolUseId: "t1", text: "우유 사기를 끝냈어요" }])).toBe("<app-context app=\"sample-todo\">\n우유 사기를 끝냈어요\n</app-context>\n\n다음은?");
        expect(withAppContext("다음은?", [])).toBe("다음은?");
    });
});
