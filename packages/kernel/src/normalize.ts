import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { SessionEvent } from "@os-playground/session";

/**
 * SDK 의 메시지를 세션의 이벤트로 옮긴다.
 *
 * ⚠ **하위 에이전트의 메시지도 최상위와 같은 이벤트로 옮기고 `parentToolUseId` 를 붙인다.** SDK 는 하위 에이전트의 메시지에 그
 *    에이전트를 멘션한 도구 호출의 번호(`parent_tool_use_id`)를 담는다. 답 · 흐르는 텍스트 · 도구 호출 · 도구 결과만 옮기고, 도구 결과가
 *    없는 user 메시지(에이전트에게 건넨 말)는 `sdk.other` 로 남긴다. 최상위 메시지에는 그 칸을 넣지 않아 지난 녹화와 모양이 같다.
 * ⚠ 하위 에이전트의 텍스트는 `forwardSubagentText` 를 켜야 온다(`runner/execute.ts` 의 `optionsOf`). 끄면 SDK 는 하위 에이전트의 도구 호출과 결과만 보낸다.
 * ⚠ 흘러나오는 조각은 텍스트(`text_delta`)만 옮긴다. 메시지 번호는 조각에 없고 `message_start` 에만 있어서, 지금 흐르는
 *    메시지의 번호를 이 함수가 기억한다. 하위 에이전트의 흐름은 최상위와 섞여 올 수 있으므로 호출한 호출마다 따로 기억한다.
 *    그래서 세션마다 `createNormalizer()` 로 새로 만든다. 다만 2026-11-05 녹화(`20261105-015309.jsonl`)에서는 하위 에이전트의
 *    흐르는 조각이 하나도 오지 않았고 완성된 메시지만 왔다.
 * ⚠ 문맥의 크기는 최상위의 모델 호출에서만 측정한다. 하위 에이전트는 제 문맥을 따로 쓰므로 그 크기를 세션의 문맥으로 적으면 틀린다.
 * ⚠ **작업 목록의 작업에 호출한 도구 호출의 번호를 붙인다.** `background_tasks_changed` 의 작업은 부모의 작업 번호
 *    (`parent_task_id`)만 담고, 작업 번호와 도구 호출의 번호를 잇는 것은 `task_started` 다. 이 함수가 그것을 기억했다가 작업의
 *    `toolUseId` 와 부모의 `parentToolUseId` 를 채운다. 백그라운드 작업은 목록에 먼저 서고 `task_started` 가 뒤에 오므로(2026-11-05
 *    녹화 `20261105-002634.jsonl`) 처음 목록에는 그 작업의 `toolUseId` 가 없다.
 * ⚠ 이벤트로 옮기지 않는 조각(`content_block_start` 등)은 빈 배열을 돌려준다. 녹화에도 남지 않는다.
 * ⚠ **문맥의 크기는 `message_start` 의 사용량에서 읽는다.** 완성된 메시지(`assistant`)의 사용량은 AI Gateway 를 지나면 0 으로
 *    온다(2026-11-04 녹화). 흐름의 첫 조각은 모델 호출마다 하나씩 오고 입력과 캐시의 토큰을 함께 담는다.
 */
type Normalizer = (message: SDKMessage) => ReadonlyArray<SessionEvent>;

const other = (message: SDKMessage): SessionEvent =>
    "subtype" in message && typeof message.subtype === "string"
        ? { kind: "sdk.other", type: message.type, subtype: message.subtype }
        : { kind: "sdk.other", type: message.type };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 도구 결과의 내용은 텍스트 하나이거나 블록의 배열이다. 텍스트 블록만 이어 붙이고 그림은 플레이스홀더로 남긴다 */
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

/** 하위 에이전트의 메시지면 그 에이전트를 멘션한 도구 호출의 번호를 이벤트에 붙일 칸이다. 최상위면 칸을 넣지 않는다 */
const parentOf = (parent: string | null): { parentToolUseId?: string } => (parent === null ? {} : { parentToolUseId: parent });

/** 흐르는 메시지의 번호를 기억하는 곳. 최상위는 빈 문자열이다 */
const TOP = "";

export const createNormalizer = (): Normalizer =>
{
    const streaming = new Map<string, string>();
    const launchedBy = new Map<string, string>();

    return (message) =>
    {
        switch (message.type)
        {
            case "system":
                if ((message.subtype === "task_started" || message.subtype === "task_progress" || message.subtype === "task_notification") && message.tool_use_id !== undefined)
                {
                    launchedBy.set(message.task_id, message.tool_use_id);
                }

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
                            tasks: message.tasks.filter((task) => task.ambient !== true).map((task) =>
                            {
                                const toolUseId = launchedBy.get(task.task_id);
                                const parentToolUseId = task.parent_task_id === undefined ? undefined : launchedBy.get(task.parent_task_id);

                                return {
                                    id: task.task_id,
                                    type: task.task_type,
                                    description: task.description,
                                    ...(task.subagent_type === undefined ? {} : { subagentType: task.subagent_type }),
                                    ...(toolUseId === undefined ? {} : { toolUseId }),
                                    ...(task.parent_task_id === undefined ? {} : { parentTaskId: task.parent_task_id }),
                                    ...(parentToolUseId === undefined ? {} : { parentToolUseId }),
                                };
                            }),
                        }]
                        : [other(message)];
            case "stream_event":
            {
                const event = message.event;
                const key = message.parent_tool_use_id ?? TOP;

                if (event.type === "message_start")
                {
                    const usage = event.message.usage;
                    const tokens = usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);

                    streaming.set(key, event.message.id);

                    return tokens > 0 && key === TOP ? [{ kind: "context.measured", tokens }] : [];
                }

                const messageId = streaming.get(key);

                if (event.type === "content_block_delta" && event.delta.type === "text_delta" && messageId !== undefined && messageId !== "")
                {
                    return [{ kind: "assistant.delta", messageId, index: event.index, text: event.delta.text, ...parentOf(message.parent_tool_use_id) }];
                }

                return [];
            }
            case "assistant":
            {
                const parent = parentOf(message.parent_tool_use_id);

                return message.message.content.flatMap((block, index): ReadonlyArray<SessionEvent> =>
                {
                    if (block.type === "text")
                    {
                        return [{ kind: "assistant.text", messageId: message.message.id, index, text: block.text, ...parent }];
                    }

                    if (block.type === "tool_use")
                    {
                        return [{ kind: "tool.called", toolUseId: block.id, name: block.name, input: isRecord(block.input) ? block.input : {}, ...parent }];
                    }

                    return [];
                });
            }
            case "user":
            {
                const content = message.message.content;

                if (typeof content === "string")
                {
                    return [other(message)];
                }

                const parent = parentOf(message.parent_tool_use_id);
                const results = content.flatMap((block): ReadonlyArray<SessionEvent> =>
                    block.type === "tool_result"
                        ? [{ kind: "tool.returned", toolUseId: block.tool_use_id, output: resultText(block.content), isError: block.is_error === true, ...parent }]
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
