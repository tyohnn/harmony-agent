import { describe, expect, it } from "vitest";

import { callWatcher, type AppToolEntry } from "./app-calls";
import { appHookOutput, withAppContext } from "./app-turn";

const board: AppToolEntry = {
    appId: "todo",
    tool: { name: "add_card", meta: { ui: { resourceUri: "ui://todo/board.html" }, "openai/toolInvocation/invoking": "만드는 중" } },
    template: { uri: "ui://todo/board.html", flavor: "mcp-app" },
};
const plain: AppToolEntry = { appId: "todo", tool: { name: "roll" } };
const tools = new Map([["mcp__todo__add_card", board], ["mcp__todo__roll", plain]]);

const stream = (event: Record<string, unknown>, parent: string | null = null) => ({ type: "stream_event", event, parent_tool_use_id: parent });
const start = (index: number, id: string, name: string) => stream({ type: "content_block_start", index, content_block: { type: "tool_use", id, name, input: {} } });
const delta = (index: number, json: string) => stream({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: json } });

describe("앱 도구 호출의 시작과 쓰는 중인 넣은 값", () =>
{
    it("모델이 앱 도구의 호출 블록을 쓰기 시작하면 app.call 을 내고, 화면 프레임이 있으면 그 주소와 프레임을 담는다", () =>
    {
        const watcher = callWatcher(tools);

        expect(watcher.onMessage(start(1, "t1", "mcp__todo__add_card"))).toEqual([{
            kind: "app.call",
            appId: "todo",
            toolUseId: "t1",
            tool: "add_card",
            toolMeta: board.tool.meta,
            resourceUri: "ui://todo/board.html",
            flavor: "mcp-app",
        }]);
        expect(watcher.onMessage(start(2, "t2", "mcp__todo__roll"))).toEqual([{ kind: "app.call", appId: "todo", toolUseId: "t2", tool: "roll" }]);
        expect(watcher.onMessage(start(3, "t3", "Bash"))).toEqual([]);
    });

    it("흘러오는 넣은 값을 닫아 읽어 app.input 으로 내되, 칸이 바뀌거나 64자 넘게 자랐을 때만 낸다", () =>
    {
        const watcher = callWatcher(tools);

        watcher.onMessage(start(0, "t1", "mcp__todo__add_card"));

        expect(watcher.onMessage(delta(0, "{\"title\": \"우"))).toEqual([{ kind: "app.input", toolUseId: "t1", arguments: { title: "우" } }]);
        expect(watcher.onMessage(delta(0, "유"))).toEqual([]);
        expect(watcher.onMessage(delta(0, `${"가".repeat(70)}"`))).toEqual([{ kind: "app.input", toolUseId: "t1", arguments: { title: `우유${"가".repeat(70)}` } }]);
        expect(watcher.onMessage(delta(0, ", \"due\": \"내"))).toMatchObject([{ kind: "app.input", arguments: { due: "내" } }]);
    });

    it("흐름 없이 tool.called 가 오면 그때 app.call 을 내고, 흐름에서 이미 냈으면 다시 내지 않는다", () =>
    {
        const watcher = callWatcher(tools);
        const called = { kind: "tool.called" as const, toolUseId: "t1", name: "mcp__todo__add_card", input: { title: "우유" } };

        expect(watcher.onEvent(called)).toMatchObject([{ kind: "app.call", toolUseId: "t1" }]);
        expect(watcher.onEvent(called)).toEqual([]);

        const streamed = callWatcher(tools);

        streamed.onMessage(start(0, "t1", "mcp__todo__add_card"));
        expect(streamed.onEvent(called)).toEqual([]);
    });

    it("하위 에이전트의 흐름과 하위 에이전트가 호출한 도구는 보지 않는다", () =>
    {
        const watcher = callWatcher(tools);

        expect(watcher.onMessage(stream({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t1", name: "mcp__todo__add_card", input: {} } }, "task-1"))).toEqual([]);
        expect(watcher.onEvent({ kind: "tool.called", toolUseId: "t2", name: "mcp__todo__add_card", input: {}, parentToolUseId: "task-1" })).toEqual([]);
    });
});

describe("앱 도구의 훅", () =>
{
    const apps = {
        prepareInput: async (toolName: string) => (toolName === "mcp__todo__read" ? { input: { file: { file_id: "file_1", download_url: "https://os/api/files/file_1" } } } : toolName === "mcp__todo__gone" ? { deny: "파일을 찾지 못했어요." } : undefined),
        afterTool: async (toolName: string) => (toolName === "mcp__todo__add_card" ? "<widget-description app=\"todo\">\n보드예요\n</widget-description>" : undefined),
    };

    it("PreToolUse 에서 파일 칸을 채운 넣은 값을 돌려주고, 정의가 항상 묻기로 둔 도구면 묻기를 지킨다", async () =>
    {
        expect(await appHookOutput("PreToolUse", { tool_name: "mcp__todo__read", tool_input: {} }, apps, false)).toEqual({ hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { file: { file_id: "file_1", download_url: "https://os/api/files/file_1" } } } });
        expect(await appHookOutput("PreToolUse", { tool_name: "mcp__todo__read", tool_input: {} }, apps, true)).toMatchObject({ hookSpecificOutput: { permissionDecision: "ask" } });
    });

    it("세션에 없는 파일을 넘기려 하면 거절하고, 고칠 것이 없으면 호출하는 쪽의 규칙을 따른다", async () =>
    {
        expect(await appHookOutput("PreToolUse", { tool_name: "mcp__todo__gone", tool_input: {} }, apps, false)).toEqual({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "파일을 찾지 못했어요." } });
        expect(await appHookOutput("PreToolUse", { tool_name: "Bash", tool_input: {} }, apps, false)).toBeUndefined();
        expect(await appHookOutput("PreToolUse", { tool_name: "mcp__todo__read" }, undefined, false)).toBeUndefined();
    });

    it("PostToolUse 에서 화면의 설명(openai/widgetDescription)을 덧붙일 문맥으로 돌려준다", async () =>
    {
        expect(await appHookOutput("PostToolUse", { tool_name: "mcp__todo__add_card", tool_use_id: "t1" }, apps, false)).toEqual({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: "<widget-description app=\"todo\">\n보드예요\n</widget-description>" } });
    });

    it("화면 상태의 modelContent 는 다음 메시지의 앞에 widget-state 프레임으로, 문맥은 app-context 프레임으로 붙는다", () =>
    {
        expect(withAppContext("정리해 줘", [
            { appId: "todo", toolUseId: "t1", text: "끝낸 카드가 있어요" },
            { appId: "todo", toolUseId: "t1", source: "state", text: "「우유 사기」를 선택했어요 <b>" },
        ])).toBe("<app-context app=\"todo\">\n끝낸 카드가 있어요\n</app-context>\n\n<widget-state app=\"todo\">\n「우유 사기」를 선택했어요 &lt;b&gt;\n</widget-state>\n\n정리해 줘");
    });
});
