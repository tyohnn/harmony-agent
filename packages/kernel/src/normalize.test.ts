import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";

import { createNormalizer } from "./normalize";

/**
 * SDK 메시지를 이벤트로 옮기는 것을 확인한다. 메시지의 모양은 2026-11-05 녹화(`20261105-*.jsonl`)의 `raw` 에서 왔다.
 *
 * ⚠ SDK 의 메시지 타입은 칸이 많아 손으로 다 채우지 않는다. 녹화를 읽을 때처럼 여기서 그 타입으로 읽는다.
 */
const sdk = (value: object): SDKMessage => value as SDKMessage;

const SESSION = { uuid: "00000000-0000-0000-0000-000000000000", session_id: "s1" };

const assistant = (parent: string | null, id: string, content: ReadonlyArray<object>): SDKMessage =>
    sdk({ type: "assistant", parent_tool_use_id: parent, message: { id, role: "assistant", content }, ...SESSION });

const toolResult = (parent: string | null, toolUseId: string, content: string, isError = false): SDKMessage =>
    sdk({ type: "user", parent_tool_use_id: parent, message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, content, is_error: isError }] }, ...SESSION });

const stream = (parent: string | null, event: object): SDKMessage => sdk({ type: "stream_event", parent_tool_use_id: parent, event, ...SESSION });

const messageStart = (parent: string | null, id: string, input: number): SDKMessage =>
    stream(parent, { type: "message_start", message: { id, usage: { input_tokens: input, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } });

const textDelta = (parent: string | null, text: string): SDKMessage => stream(parent, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });

const system = (subtype: string, fields: object): SDKMessage => sdk({ type: "system", subtype, ...fields, ...SESSION });

describe("SDK 메시지 옮기기 · 작업 목록", () =>
{
    it("background_tasks_changed 는 활동이 아닌 작업(ambient)을 뺀 목록 전체로 옮긴다", () =>
    {
        const normalize = createNormalizer();
        const message = {
            type: "system",
            subtype: "background_tasks_changed",
            tasks: [
                { task_id: "b1", task_type: "local_bash", description: "Start dev server" },
                { task_id: "b2", task_type: "local_agent", description: "Explore repo", subagent_type: "Explore" },
                { task_id: "b3", task_type: "monitor", description: "watch", ambient: true },
            ],
            uuid: "00000000-0000-0000-0000-000000000000",
            session_id: "s1",
        } satisfies SDKMessage;

        expect(normalize(message)).toEqual([{
            kind: "tasks.background",
            tasks: [
                { id: "b1", type: "local_bash", description: "Start dev server" },
                { id: "b2", type: "local_agent", description: "Explore repo", subagentType: "Explore" },
            ],
        }]);
    });

    it("작업은 앞서 받은 task_started 로 실행한 도구 호출의 번호를, 부모 작업이 있으면 그 작업 번호와 부모를 호출한 도구 호출의 번호를 함께 든다", () =>
    {
        const normalize = createNormalizer();

        expect(normalize(system("task_started", { task_id: "a1", tool_use_id: "toolu_task", description: "Review", task_type: "local_agent", is_backgrounded: false }))).toEqual([{ kind: "sdk.other", type: "system", subtype: "task_started" }]);
        normalize(system("task_started", { task_id: "b1", tool_use_id: "toolu_bash", description: "Tail log", task_type: "local_bash", parent_task_id: "a1" }));

        expect(normalize(system("background_tasks_changed", {
            tasks: [
                { task_id: "b1", task_type: "local_bash", description: "Tail log", parent_task_id: "a1" },
                { task_id: "b2", task_type: "local_bash", description: "Unknown parent", parent_task_id: "zz" },
            ],
        }))).toEqual([{
            kind: "tasks.background",
            tasks: [
                { id: "b1", type: "local_bash", description: "Tail log", toolUseId: "toolu_bash", parentTaskId: "a1", parentToolUseId: "toolu_task" },
                { id: "b2", type: "local_bash", description: "Unknown parent", parentTaskId: "zz" },
            ],
        }]);
    });
});

describe("SDK 메시지 옮기기 · 하위 에이전트", () =>
{
    it("하위 에이전트의 답 · 도구 호출 · 도구 결과는 최상위와 같은 이벤트로 옮기고, 그 에이전트를 멘션한 도구 호출의 번호(parentToolUseId)를 붙인다", () =>
    {
        const normalize = createNormalizer();

        expect(normalize(assistant("toolu_task", "msg_sub", [
            { type: "text", text: "파일을 읽을게요" },
            { type: "tool_use", id: "toolu_read", name: "Read", input: { file_path: "/w/src/index.js" } },
        ]))).toEqual([
            { kind: "assistant.text", messageId: "msg_sub", index: 0, text: "파일을 읽을게요", parentToolUseId: "toolu_task" },
            { kind: "tool.called", toolUseId: "toolu_read", name: "Read", input: { file_path: "/w/src/index.js" }, parentToolUseId: "toolu_task" },
        ]);
        expect(normalize(toolResult("toolu_task", "toolu_read", "1\tconst x = 1;"))).toEqual([
            { kind: "tool.returned", toolUseId: "toolu_read", output: "1\tconst x = 1;", isError: false, parentToolUseId: "toolu_task" },
        ]);
    });

    it("최상위 메시지는 parentToolUseId 칸 없이 옮긴다", () =>
    {
        const normalize = createNormalizer();

        expect(normalize(assistant(null, "msg_top", [{ type: "tool_use", id: "toolu_task", name: "Task", input: { description: "Review" } }]))).toEqual([
            { kind: "tool.called", toolUseId: "toolu_task", name: "Task", input: { description: "Review" } },
        ]);
        expect(normalize(toolResult(null, "toolu_task", "요약"))).toEqual([{ kind: "tool.returned", toolUseId: "toolu_task", output: "요약", isError: false }]);
    });

    it("도구 결과가 없는 하위 에이전트의 user 메시지(에이전트에게 건넨 말)는 sdk.other 로 남는다", () =>
    {
        const normalize = createNormalizer();
        const prompt = sdk({ type: "user", parent_tool_use_id: "toolu_task", message: { role: "user", content: [{ type: "text", text: "src/index.js 를 읽어 줘" }] }, ...SESSION });

        expect(normalize(prompt)).toEqual([{ kind: "sdk.other", type: "user" }]);
    });

    it("하위 에이전트의 흐르는 텍스트 조각도 parentToolUseId 를 붙여 옮기고, 그 모델 호출의 문맥 크기는 측정하지 않는다", () =>
    {
        const normalize = createNormalizer();

        expect(normalize(messageStart("toolu_task", "msg_sub", 900))).toEqual([]);
        expect(normalize(textDelta("toolu_task", "읽"))).toEqual([{ kind: "assistant.delta", messageId: "msg_sub", index: 0, text: "읽", parentToolUseId: "toolu_task" }]);
    });

    it("하위 에이전트의 조각이 사이에 끼어도 최상위의 흐르는 메시지 번호는 그대로다", () =>
    {
        const normalize = createNormalizer();

        expect(normalize(messageStart(null, "msg_top", 1200))).toEqual([{ kind: "context.measured", tokens: 1200 }]);
        normalize(messageStart("toolu_task", "msg_sub", 900));
        normalize(textDelta("toolu_task", "가"));

        expect(normalize(textDelta(null, "나"))).toEqual([{ kind: "assistant.delta", messageId: "msg_top", index: 0, text: "나" }]);
    });
});
