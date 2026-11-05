import type { McpHttpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { appToolName, modelVisible, templateOf, type AppManifest, type WidgetTemplate } from "@os-playground/apps";
import type { AppContext, SessionEvent } from "@os-playground/session";

import { appTools, type AppToolInfo } from "./apps";
import { grantHeaders, sessionGrant } from "./grants";
import type { RunContext } from "./run";

/**
 * 실물 차례 하나에서 앱이 하는 일. 앱의 MCP 서버를 SDK 에 넘기고, 앱의 도구가 화면 틀을 가진 채 답하면 `app.widget` 을 낸다.
 *
 * ⚠ **훅을 앱에 보내지 않는다.** 훅은 커널 안의 동기 제어와 녹취에만 쓴다. 앱은 웹훅과 읽기 API 로 장부의 대화를 읽는다.
 * ⚠ **앱 서버의 이름은 앱 번호다.** 클로드 코드는 그 도구를 `mcp__<번호>__<도구>` 로 부른다. 도구 검색 뒤로 미루지 않게
 *    `alwaysLoad` 를 켠다.
 * ⚠ **묻지 않는 도구는 `readOnlyHint` 가 참인 것뿐이다.** 서버를 통째로 `allowedTools` 에 넣으면 지우는 도구까지 묻지 않고
 *    돈다. 나머지는 세션의 권한 방식과 정의의 도구 정책(늘 묻기 · 막기)을 그대로 따른다.
 * ⚠ MCP 요청의 머리에 이 세션을 읽는 열쇠를 싣는다(`grants.ts`). 모델이 도구 인자로 대화를 옮겨 주지 않아도 앱이 읽는다.
 * ⚠ **화면의 답은 도구 결과를 실은 SDK 메시지의 `tool_use_result` 에서 읽는다.** 거기에 `structuredContent` 와 `_meta` 가 남는다.
 *    PostToolUse 훅의 `tool_response` 와 사건의 `output` 은 글뿐이다. 그 메시지가 없을 때만 훅의 답을, 그것도 없으면 글을 쓰고,
 *    글에서 JSON 을 찾아 `structuredContent` 로 쓴다(MCP 명세가 권하는 뒤 호환 글).
 * ⚠ 클로드 코드는 도구가 낸 글 블록을 모델에 넘기지 않고 `structuredContent` 의 JSON 을 글 하나로 넘긴다. 그래서 `content` 는
 *    앱이 낸 글 블록이 아니라 그 JSON 글이다(`docs/findings.md`).
 * ⚠ 재생은 이 일을 하지 않는다. 녹취에 남은 `app.widget` 을 그대로 낸다.
 */
export interface AppTurn
{
    readonly context: RunContext;
    readonly servers: Readonly<Record<string, McpHttpServerConfig>>;
    readonly allowedTools: ReadonlyArray<string>;
}

interface Template
{
    readonly appId: string;
    readonly tool: AppToolInfo;
    readonly template: WidgetTemplate;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const jsonObject = (text: string): Record<string, unknown> | undefined =>
{
    try
    {
        const parsed: unknown = JSON.parse(text);

        return isRecord(parsed) ? parsed : undefined;
    }
    catch
    {
        return undefined;
    }
};

const textBlocks = (text: string): ReadonlyArray<unknown> => [{ type: "text", text }];

/** 도구의 답(SDK 의 `tool_use_result` · 훅의 `tool_response`, 없으면 도구 결과의 글)을 MCP 의 CallToolResult 모양으로 옮긴다 */
export const callResultOf = (response: unknown, output: string): Readonly<Record<string, unknown>> =>
{
    const given = isRecord(response) ? response.content : response;
    const content: ReadonlyArray<unknown> = Array.isArray(given) ? given : textBlocks(typeof given === "string" ? given : output);
    const structuredGiven = isRecord(response) && isRecord(response.structuredContent) ? response.structuredContent : undefined;
    const fromText = content.map((block) => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? jsonObject(block.text) : undefined)).find((found) => found !== undefined);
    const structured = structuredGiven ?? fromText;
    const meta = isRecord(response) && isRecord(response._meta) ? response._meta : undefined;

    return { content, ...(structured === undefined ? {} : { structuredContent: structured }), ...(meta === undefined ? {} : { _meta: meta }) };
};

/**
 * 도구 결과를 실은 SDK 메시지에서 그 호출의 `tool_use_result` 를 꺼낸다. 메시지가 다른 호출의 결과를 실었거나 결과를 여럿
 * 실었으면 어느 호출의 것인지 가릴 수 없어 쓰지 않는다.
 */
export const sdkToolResult = (raw: unknown, toolUseId: string): Readonly<Record<string, unknown>> | undefined =>
{
    if (!isRecord(raw) || raw.type !== "user" || !isRecord(raw.tool_use_result) || !isRecord(raw.message) || !Array.isArray(raw.message.content))
    {
        return undefined;
    }

    const results: ReadonlyArray<unknown> = raw.message.content.filter((block) => isRecord(block) && block.type === "tool_result");
    const only = results.length === 1 ? results[0] : undefined;

    return isRecord(only) && only.tool_use_id === toolUseId ? raw.tool_use_result : undefined;
};

/**
 * 사건을 지켜보다 앱의 화면 사건을 만든다. 돌려준 함수에 사건과 그 사건을 낳은 SDK 메시지를 차례대로 넣으면, 그 뒤에 낼 사건을
 * 돌려준다.
 *
 * ⚠ 훅과 도구 결과는 어느 쪽이 먼저 와도 된다. 결과가 오면 낸다. 실패한 호출에는 화면을 세우지 않는다.
 */
export const widgetWatcher = (templates: ReadonlyMap<string, Template>): ((event: SessionEvent, raw?: unknown) => ReadonlyArray<SessionEvent>) =>
{
    const calls = new Map<string, { readonly template: Template; readonly input: Readonly<Record<string, unknown>>; response?: unknown; done: boolean }>();

    const widget = (toolUseId: string, output: string, raw: unknown): ReadonlyArray<SessionEvent> =>
    {
        const call = calls.get(toolUseId);

        if (call === undefined || call.done)
        {
            return [];
        }

        call.done = true;

        return [{
            kind: "app.widget",
            appId: call.template.appId,
            toolUseId,
            tool: call.template.tool.name,
            resourceUri: call.template.template.uri,
            flavor: call.template.template.flavor,
            input: call.input,
            result: callResultOf(sdkToolResult(raw, toolUseId) ?? call.response, output),
            ...(call.template.tool.meta === undefined ? {} : { toolMeta: call.template.tool.meta }),
        }];
    };

    return (event, raw) =>
    {
        switch (event.kind)
        {
            case "tool.called":
            {
                const template = templates.get(event.name);

                if (template !== undefined)
                {
                    calls.set(event.toolUseId, { template, input: event.input, done: false });
                }

                return [];
            }
            case "hook":
            {
                const input = event.input;

                if (event.name !== "PostToolUse" || !isRecord(input) || typeof input.tool_use_id !== "string")
                {
                    return [];
                }

                const call = calls.get(input.tool_use_id);

                if (call !== undefined)
                {
                    call.response = input.tool_response;
                }

                return [];
            }
            case "tool.returned":
                return event.isError ? [] : widget(event.toolUseId, event.output, raw);
            default:
                return [];
        }
    };
};

/** 모델이 부르면 묻지 않을 앱의 도구. 읽기만 한다고 적었고(`readOnlyHint`) 모델이 보는 도구만 고른다 */
export const autoAllowedTools = (appId: string, tools: ReadonlyArray<AppToolInfo>): ReadonlyArray<string> =>
    tools.filter((tool) => tool.annotations?.readOnlyHint === true && modelVisible(tool.meta)).map((tool) => appToolName(appId, tool.name));

/** 차례 하나의 앱. 앱마다 도구 목록을 읽어 화면 틀이 있는 도구를 찾는다. 닿지 않는 앱은 화면 없이 도구만 넘긴다 */
export const appTurn = async (apps: ReadonlyArray<AppManifest>, sessionId: string, context: RunContext): Promise<AppTurn> =>
{
    const catalogs = await Promise.all(apps.map(async (app) => ({ app, tools: await appTools(app) })));
    const templates = new Map(catalogs.flatMap(({ app, tools }) => tools.flatMap((tool): ReadonlyArray<readonly [string, Template]> =>
    {
        const template = templateOf(tool.meta);

        return template === undefined ? [] : [[appToolName(app.id, tool.name), { appId: app.id, tool, template }]];
    })));
    const watch = widgetWatcher(templates);
    const servers = Object.fromEntries(apps.map((app): [string, McpHttpServerConfig] => [app.id, { type: "http", url: app.server.url, headers: { ...grantHeaders(sessionGrant(app.id, sessionId)) }, alwaysLoad: true }]));

    return {
        context: {
            ...context,
            emit: (event, raw) =>
            {
                context.emit(event, raw);

                for (const extra of watch(event, raw))
                {
                    context.emit(extra);
                }
            },
        },
        servers,
        allowedTools: catalogs.flatMap(({ app, tools }) => autoAllowedTools(app.id, tools)),
    };
};

/** 앱이 준 글을 틀 안에 넣을 수 있게 바꿔 적는다. 글에 `</app-context>` 가 있어도 틀을 닫지 못한다 */
const escapeFrame = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * 화면이 붙인 문맥을 모델에 보낼 글 앞에 붙인다. 사람이 적은 글(`user.said`)은 그대로 둔다.
 *
 * ⚠ 문맥의 글은 앱이 정한 것이라 바꿔 적는다(`escapeFrame`). 앱 번호는 매니페스트가 소문자 · 숫자 · 하이픈으로 좁혔다.
 */
export const withAppContext = (text: string, contexts: ReadonlyArray<AppContext>): string =>
    contexts.length === 0
        ? text
        : [...contexts.map((context) => `<app-context app="${context.appId}">\n${escapeFrame(context.text)}\n</app-context>`), text].join("\n\n");
