import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { SessionEvent } from "@os-playground/session";

/**
 * SDK 의 메시지를 세션의 사건으로 옮긴다.
 *
 * ⚠ **최상위 대화만 옮긴다.** 하위 에이전트의 메시지(`parent_tool_use_id` 가 있는 것)는 `sdk.other` 로 남긴다.
 * ⚠ 흘러나오는 조각은 글(`text_delta`)만 옮긴다. 메시지 번호는 조각에 없고 `message_start` 에만 있어서, 지금 흐르는
 *    메시지의 번호를 이 함수가 기억한다. 그래서 세션마다 `createNormalizer()` 로 새로 만든다.
 * ⚠ 사건으로 옮기지 않는 조각(`content_block_start` 등)은 빈 배열을 돌려준다. 녹취에도 남지 않는다.
 * ⚠ **문맥의 크기는 `message_start` 의 사용량에서 읽는다.** 완성된 메시지(`assistant`)의 사용량은 AI Gateway 를 지나면 0 으로
 *    온다(2026-11-04 녹취). 흐름의 첫 조각은 모델 호출마다 하나씩 오고 입력과 캐시의 토큰을 함께 싣는다.
 */
type Normalizer = (message: SDKMessage) => ReadonlyArray<SessionEvent>;

const other = (message: SDKMessage): SessionEvent =>
    "subtype" in message && typeof message.subtype === "string"
        ? { kind: "sdk.other", type: message.type, subtype: message.subtype }
        : { kind: "sdk.other", type: message.type };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 도구 결과의 내용은 글 하나이거나 블록의 배열이다. 글 블록만 이어 붙이고 그림은 자리표시로 남긴다 */
const resultText = (content: unknown): string =>
{
    if (typeof content === "string")
    {
        return content;
    }

    if (!Array.isArray(content))
    {
        return "";
    }

    return content
        .map((block) => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : isRecord(block) && block.type === "image" ? "[그림]" : ""))
        .filter((text) => text !== "")
        .join("\n");
};

export const createNormalizer = (): Normalizer =>
{
    let streaming = "";

    return (message) =>
    {
        switch (message.type)
        {
            case "system":
                return message.subtype === "init"
                    ? [{
                        kind: "session.started",
                        sessionId: message.session_id,
                        model: message.model,
                        cwd: message.cwd,
                        tools: message.tools,
                        permissionMode: message.permissionMode,
                        slashCommands: message.slash_commands,
                        mcpServers: message.mcp_servers.map((server) => ({ name: server.name, status: server.status })),
                    }]
                    : message.subtype === "background_tasks_changed"
                        ? [{
                            kind: "tasks.background",
                            tasks: message.tasks.filter((task) => task.ambient !== true).map((task) => ({
                                id: task.task_id,
                                type: task.task_type,
                                description: task.description,
                                ...(task.subagent_type === undefined ? {} : { subagentType: task.subagent_type }),
                            })),
                        }]
                        : [other(message)];
            case "stream_event":
            {
                if (message.parent_tool_use_id !== null)
                {
                    return [];
                }

                const event = message.event;

                if (event.type === "message_start")
                {
                    const usage = event.message.usage;
                    const tokens = usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);

                    streaming = event.message.id;

                    return tokens > 0 ? [{ kind: "context.measured", tokens }] : [];
                }

                if (event.type === "content_block_delta" && event.delta.type === "text_delta" && streaming !== "")
                {
                    return [{ kind: "assistant.delta", messageId: streaming, index: event.index, text: event.delta.text }];
                }

                return [];
            }
            case "assistant":
            {
                if (message.parent_tool_use_id !== null)
                {
                    return [other(message)];
                }

                return message.message.content.flatMap((block, index): ReadonlyArray<SessionEvent> =>
                {
                    if (block.type === "text")
                    {
                        return [{ kind: "assistant.text", messageId: message.message.id, index, text: block.text }];
                    }

                    if (block.type === "tool_use")
                    {
                        return [{ kind: "tool.called", toolUseId: block.id, name: block.name, input: isRecord(block.input) ? block.input : {} }];
                    }

                    return [];
                });
            }
            case "user":
            {
                const content = message.message.content;

                if (message.parent_tool_use_id !== null || typeof content === "string")
                {
                    return [other(message)];
                }

                const results = content.flatMap((block): ReadonlyArray<SessionEvent> =>
                    block.type === "tool_result"
                        ? [{ kind: "tool.returned", toolUseId: block.tool_use_id, output: resultText(block.content), isError: block.is_error === true }]
                        : []);

                return results.length === 0 ? [other(message)] : results;
            }
            case "result":
                return [{
                    kind: "session.finished",
                    subtype: message.subtype,
                    isError: message.is_error,
                    costUsd: message.total_cost_usd,
                    durationMs: message.duration_ms,
                    turns: message.num_turns,
                    usage: {
                        input: message.usage.input_tokens,
                        output: message.usage.output_tokens,
                        cacheRead: message.usage.cache_read_input_tokens,
                        cacheWrite: message.usage.cache_creation_input_tokens,
                    },
                    ...(message.subtype === "success" ? { result: message.result } : { result: message.errors.join("\n") }),
                }];
            default:
                return [other(message)];
        }
    };
};
