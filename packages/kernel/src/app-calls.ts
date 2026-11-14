import { recoverJson, type WidgetTemplate } from "@os-playground/apps";
import type { SessionEvent } from "@os-playground/session";

import type { AppToolInfo } from "./apps";

/**
 * 실물 턴에서 앱 도구 호출의 시작과 쓰는 중인 넣은 값을 이벤트로 낸다(7b).
 *
 * ⚠ **화면은 도구의 답을 기다리지 않고 선다.** 모델이 앱 도구의 호출 블록을 쓰기 시작하면(흐름의 `content_block_start`) `app.call`
 *    을 내고, 넣은 값이 흘러오면(`input_json_delta`) 닫아 읽은 값을 `app.input` 으로 낸다. 창은 `app.call` 에서 화면을 띄우고
 *    `ui/notifications/tool-input-partial` 로 넣은 값을 보낸다. 흐름이 없으면 `tool.called` 뒤에 `app.call` 을 낸다.
 * ⚠ 하위 에이전트의 흐름(`parent_tool_use_id` 가 있는 것)은 보지 않는다. 세션의 대화에 서지 않는 호출이다.
 * ⚠ 넣은 값은 칸이 바뀌거나 64자 넘게 자랐을 때만 낸다. 조각마다 내면 DB 에 같은 값이 수십 번 쌓인다.
 */
export interface AppToolEntry
{
    readonly appId: string;
    readonly tool: AppToolInfo;
    readonly template?: WidgetTemplate;
}

const GROWTH = 64;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const announce = (entry: AppToolEntry, toolUseId: string): SessionEvent => ({
    kind: "app.call",
    appId: entry.appId,
    toolUseId,
    tool: entry.tool.name,
    ...(entry.tool.meta === undefined ? {} : { toolMeta: entry.tool.meta }),
    ...(entry.template === undefined ? {} : { resourceUri: entry.template.uri, flavor: entry.template.flavor }),
});

interface Streaming
{
    readonly toolUseId: string;
    json: string;
    last: string;
    keys: string;
}

export interface CallWatcher
{
    /** SDK 메시지 하나. 흐름의 조각에서 `app.call` · `app.input` 을 낸다 */
    readonly onMessage: (raw: unknown) => ReadonlyArray<SessionEvent>;
    /** 이벤트 하나. 흐름 없이 온 앱 도구 호출에 `app.call` 을 낸다 */
    readonly onEvent: (event: SessionEvent) => ReadonlyArray<SessionEvent>;
}

export const callWatcher = (tools: ReadonlyMap<string, AppToolEntry>): CallWatcher =>
{
    const announced = new Set<string>();
    const streaming = new Map<number, Streaming>();

    const start = (index: number, block: unknown): ReadonlyArray<SessionEvent> =>
    {
        const entry = isRecord(block) && block.type === "tool_use" && typeof block.name === "string" ? tools.get(block.name) : undefined;

        if (entry === undefined || !isRecord(block) || typeof block.id !== "string")
        {
            streaming.delete(index);

            return [];
        }

        streaming.set(index, { toolUseId: block.id, json: "", last: "", keys: "" });

        if (announced.has(block.id))
        {
            return [];
        }

        announced.add(block.id);

        return [announce(entry, block.id)];
    };

    const grow = (index: number, chunk: string): ReadonlyArray<SessionEvent> =>
    {
        const open = streaming.get(index);

        if (open === undefined)
        {
            return [];
        }

        open.json += chunk;

        const parsed = recoverJson(open.json);
        const text = parsed === undefined ? "" : JSON.stringify(parsed);
        const keys = parsed === undefined ? "" : Object.keys(parsed).join("\u0000");

        if (parsed === undefined || text === open.last || (keys === open.keys && text.length - open.last.length < GROWTH))
        {
            return [];
        }

        open.last = text;
        open.keys = keys;

        return [{ kind: "app.input", toolUseId: open.toolUseId, arguments: parsed }];
    };

    return {
        onMessage: (raw) =>
        {
            if (!isRecord(raw) || raw.type !== "stream_event" || (raw.parent_tool_use_id !== null && raw.parent_tool_use_id !== undefined) || !isRecord(raw.event))
            {
                return [];
            }

            const event = raw.event;
            const index = typeof event.index === "number" ? event.index : -1;

            switch (event.type)
            {
                case "content_block_start":
                    return start(index, event.content_block);
                case "content_block_delta":
                    return isRecord(event.delta) && event.delta.type === "input_json_delta" && typeof event.delta.partial_json === "string" ? grow(index, event.delta.partial_json) : [];
                case "content_block_stop":
                    streaming.delete(index);

                    return [];
                default:
                    return [];
            }
        },
        onEvent: (event) =>
        {
            if (event.kind !== "tool.called" || event.parentToolUseId !== undefined || announced.has(event.toolUseId))
            {
                return [];
            }

            const entry = tools.get(event.name);

            if (entry === undefined)
            {
                return [];
            }

            announced.add(event.toolUseId);

            return [announce(entry, event.toolUseId)];
        },
    };
};
