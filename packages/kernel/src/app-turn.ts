import type { McpHttpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { appToolName, connectionNote, fileParamsOf, gateOfTools, modelVisible, resultChallenge, securitySchemesOf, templateOf, toolAccess, widgetDescriptionOf, type AppManifest, type BearerChallenge, type ToolConnection, type WidgetTemplate } from "@os-playground/apps";
import type { AppContext, Attachment, SessionEvent } from "@os-playground/session";
import { Option, Schema } from "effect";

import { settleChallenge, toolConnection } from "./app-auth/challenge";
import { bearerFor } from "./app-auth/credentials";
import { listAllTools } from "./app-catalog";
import { callWatcher, type AppToolEntry } from "./app-calls";
import { resolveToolFiles, type SessionFile } from "./app-files";
import { toolFilterOf } from "./app-tool-filter";
import { appResource, appToolList, withClient, type AppToolInfo } from "./apps";
import { type KernelConfig } from "./config";
import { toolPermissionsOf, type ToolPolicies } from "./tool-permissions";
import { isImageType } from "./attachments";
import { grantHeaders, sessionGrant } from "./grants";
import type { RunContext } from "./run";
import { loggedAs } from "./failure";
import { myInstallations } from "./installations";

/**
 * 실물 턴 하나에서 앱이 하는 일. 앱의 MCP 서버를 SDK 에 넘기고, 앱의 도구가 화면 프레임을 가진 채 답하면 `app.widget` 을 낸다.
 *
 * ⚠ **훅을 앱에 보내지 않는다.** 훅은 커널 안의 동기 제어와 녹화에만 쓴다. 앱은 웹훅과 읽기 API 로 DB 의 대화를 읽는다.
 * ⚠ **앱 서버의 이름은 앱 번호다.** 클로드 코드는 그 도구를 `mcp__<번호>__<도구>` 로 호출한다. 붙여 넣은 사설 앱 · 스토어의 앱은 도구 검색
 *    뒤로 미루지 않게 `alwaysLoad` 를 켜고, **커넥터에서 온 앱은 미룬다**(2026-11-06). 같은 커넥터를 여러 계정으로 이으면 도구가 연결마다 한 벌씩
 *    늘고, 미룬 서버는 턴 사이에 더해도 캐시한 앞머리를 흔들지 않는다(`docs/findings.md`). 같은 커넥터의 연결이 여럿이면 턴 앞에
 *    연결 목록(`note`, `connectionNote`)을 붙여 모델이 서버 이름으로 연결을 선택하게 한다.
 * ⚠ **묻지 않는 도구는 `readOnlyHint` 가 참인 것뿐이다.** 서버를 통째로 `allowedTools` 에 넣으면 삭제하는 도구까지 묻지 않고
 *    실행된다. 나머지는 세션의 권한 방식과 고용한 에이전트의 도구 권한(늘 묻기 · 끄기)을 그대로 따른다.
 * ⚠ MCP 요청의 머리에 이 세션을 읽는 키를 싣는다(`grants.ts`). 모델이 도구 인자로 대화를 옮겨 주지 않아도 앱이 읽는다.
 * ⚠ **OAuth 로 지켜지는 앱은 금고의 토큰을 `Authorization: Bearer` 머리로 싣는다(7b-2).** 턴이 실행되는 동안 끝나지 않게 10분보다 적게
 *    남았으면 턴 앞에 갱신한다. 연결하지 않았거나 다시 연결해야 하는 앱은 SDK 에 넘기지 않는다. 넘기면 클로드 코드가 401 을 받고
 *    제 OAuth 흐름을 열려 하는데, 그 흐름은 이 창의 금고를 모르고 사람에게 보일 자리도 없다.
 * ⚠ **화면의 답은 도구 결과를 실은 SDK 메시지의 `tool_use_result` 에서 읽는다.** 거기에 `structuredContent` 와 `_meta` 가 남는다.
 *    PostToolUse 훅의 `tool_response` 와 이벤트의 `output` 은 글뿐이다. 그 메시지가 없을 때만 훅의 답을, 그것도 없으면 글을 쓰고,
 *    글에서 JSON 을 찾아 `structuredContent` 로 쓴다(MCP 명세가 권하는 뒤 호환 글).
 * ⚠ 클로드 코드는 도구가 낸 글 블록을 모델에 넘기지 않고 `structuredContent` 의 JSON 을 글 하나로 넘긴다. 그래서 `content` 는
 *    앱이 낸 글 블록이 아니라 그 JSON 글이다(`docs/findings.md`).
 * ⚠ **모델이 보지 않을 도구는 SDK 의 `disallowedTools` 로 모델의 맥락에서 뺀다.** 화면만 호출하는 도구(`ui.visibility: ["app"]` · 옛 이름
 *    `openai/visibility: "private"`)와, `securitySchemes` 로 보아 지금 호출할 수 없는 도구(연결하지 않은 앱의 `oauth2` 도구 · 범위가 모자란 도구)다.
 * ⚠ 모델이 호출한 앱 도구가 오류 결과에 `mcp/www_authenticate` 를 실으면 401 과 같은 처리기로 금고에 적는다(`app-auth/challenge.ts`). 화면에는
 *    앱 목록과 다음 화면의 「연결하기」로 선다.
 * ⚠ 재생은 이 일을 하지 않는다. 녹화에 남은 `app.widget` 을 그대로 낸다.
 * ⚠ 앱 도구의 호출은 시작할 때 `app.call`, 넣은 값이 흐를 때 `app.input` 으로 알린다(`app-calls.ts`). 창이 답을 기다리지 않고 화면을
 *    띄우고 실행되는 동안의 글(`openai/toolInvocation/invoking`)을 보인다(7b).
 * ⚠ 파일 칸(`openai/fileParams`)이 있는 도구는 PreToolUse 에서 넣은 값을 세션의 파일로 다시 채운다(`prepareInput`). 모델이 지어 넣은
 *    `download_url` 은 버린다. 화면 프레임의 `openai/widgetDescription` 은 PostToolUse 의 덧붙일 문맥으로 모델에 보인다(`afterTool`).
 */
export type PreparedInput = { readonly input: Readonly<Record<string, unknown>> } | { readonly deny: string };

export interface AppTurn
{
    readonly context: RunContext;
    readonly servers: Readonly<Record<string, McpHttpServerConfig>>;
    readonly allowedTools: ReadonlyArray<string>;
    /** 조직의 도구 권한이 「승인 필요」로 정한 도구. 훅이 묻기로 돌려보낸다(`real-answers.ts`) */
    readonly alwaysAsk: ReadonlyArray<string>;
    /**
     * 모델의 맥락에서 뺄 앱의 도구(화면만 호출하는 도구 · 지금 연결이나 범위가 모자라 호출할 수 없는 도구)와, 스토어의 목록이 보류한 새 도구(7c-4).
     * SDK 가 서버에 바로 붙어 목록을 받으므로 `disallowedTools` 로 막는다
     */
    readonly disallowedTools: ReadonlyArray<string>;
    /** SDK 메시지 하나를 본다. 흐름의 조각에서 앱 도구 호출의 시작과 넣은 값을 낸다 */
    readonly observe: (raw: unknown) => void;
    /** 모델이 호출한 앱 도구의 넣은 값을 고친다. 고칠 것이 없으면 `undefined` */
    readonly prepareInput: (toolName: string, input: unknown) => Promise<PreparedInput | undefined>;
    /** 앱 도구가 답한 뒤 모델에 덧붙일 글. 없으면 `undefined` */
    readonly afterTool: (toolName: string) => Promise<string | undefined>;
    /** 같은 커넥터의 연결이 여럿이면 모델 입력 앞에 붙일 연결 목록. 없으면 `undefined` */
    readonly note?: string;
    /** 연결하지 않았거나 다시 연결해야 해서 SDK 에 넘기지 않은 앱의 번호(2026-11-18, 에이전트 정의의 앱이 빠진 이유로 알린다) */
    readonly unconnected: ReadonlyArray<string>;
    /** SDK 에 넘긴 앱마다 그 앱의 도구 이름(앱이 낸 그대로). 고용한 에이전트의 도구마다 권한을 실을 때 쓴다(`deploymentToolGates`). 목록을 읽지 못한 앱은 비어 있다 */
    readonly tools: Readonly<Record<string, ReadonlyArray<string>>>;
}

interface Template
{
    readonly appId: string;
    readonly tool: AppToolInfo;
    readonly template: WidgetTemplate;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const decodeObject = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));

const jsonObject = (text: string): Record<string, unknown> | undefined =>
{
    return Option.getOrUndefined(decodeObject(text));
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
 * 이벤트를 지켜보다 앱의 화면 이벤트를 만든다. 돌려준 함수에 이벤트와 그 이벤트를 낳은 SDK 메시지를 차례대로 넣으면, 그 뒤에 낼 이벤트를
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

/** 조직의 도구 권한이 승인 필요일 때 사람에게 보일 이유 */
export const ORG_ASK_REASON = "조직의 도구 권한이 승인 필요예요.";

const OPEN: ToolConnection = { connected: true };

/** 모델이 지금 호출할 수 있는 도구인가. 모델이 보는 도구이고, `securitySchemes` 로 보아 지금 연결 · 범위로 호출할 수 있어야 한다 */
const modelCallable = (tool: AppToolInfo, connection: ToolConnection): boolean =>
    modelVisible(tool.meta) && toolAccess(securitySchemesOf(tool), connection, tool.name) === "open";

/**
 * 모델이 호출하면 묻지 않을 앱의 도구. 조직이 정하지 않은 도구는 읽기만 한다고 적은 것(`readOnlyHint`)이고, 조직이 「늘 허용」으로 정한 도구는 쓰기여도 포함한다
 * (2026-11-08, 도메인의 `gateOfTools`). 모델이 지금 호출할 수 있는 도구만 선택한다.
 */
export const autoAllowedTools = (appId: string, tools: ReadonlyArray<AppToolInfo>, connection: ToolConnection = OPEN, policies: ToolPolicies = {}): ReadonlyArray<string> =>
    gateOfTools(tools.filter((tool) => modelCallable(tool, connection)), policies).allow.map((name) => appToolName(appId, name));

/** 조직이 「승인 필요」로 정한 앱의 도구. 세션의 권한 방식과 상관없이 PreToolUse 훅이 사람에게 묻는다. 사람이 없는 턴은 허용으로 옮긴다(`turn-real.ts`, 2026-11-19) */
export const askedTools = (appId: string, tools: ReadonlyArray<AppToolInfo>, connection: ToolConnection = OPEN, policies: ToolPolicies = {}): ReadonlyArray<string> =>
    gateOfTools(tools.filter((tool) => modelCallable(tool, connection)), policies).ask.map((name) => appToolName(appId, name));

/** 조직이 「승인 필요」로 적어 둔 도구 이름. 서버의 도구 목록과 상관없이 정책의 줄에서 읽는다 */
const persistedAsks = (appId: string, policies: ToolPolicies): ReadonlyArray<string> =>
    Object.entries(policies).filter(([, policy]) => policy === "ask").map(([tool]) => appToolName(appId, tool));

/** 모델의 맥락에서 뺄 앱의 도구. 화면만 호출하는 도구와 지금 연결 · 범위로 호출할 수 없는 도구(범위가 모자란 도구 · 403 을 받아 막힌 도구)다 */
export const hiddenTools = (appId: string, tools: ReadonlyArray<AppToolInfo>, connection: ToolConnection = OPEN): ReadonlyArray<string> =>
    tools.filter((tool) => !modelCallable(tool, connection)).map((tool) => appToolName(appId, tool.name));

/**
 * 모델이 호출한 앱 도구의 오류 결과에 실린 도전. 도구 결과를 실은 SDK 메시지의 `tool_use_result` 에서 `_meta["mcp/www_authenticate"]` 를 읽는다.
 *
 * ⚠ 클로드 코드는 오류 결과의 `_meta` 를 `tool_use_result` 에만 남긴다(녹화 `20261106-015200`). 그때 `content` 는 블록이 아니라 「Error: 」를 붙인
 *    글 하나다. user 메시지의 `tool_result` 블록과 훅에는 `_meta` 가 없고, 오류면 PostToolUse 대신 글(`error`)만 실은 PostToolUseFailure 가 온다.
 *    그래서 도전은 이 메시지에서만 읽는다.
 */
export const toolChallenge = (raw: unknown, toolUseId: string): BearerChallenge | undefined =>
{
    const result = sdkToolResult(raw, toolUseId);

    return result === undefined ? undefined : resultChallenge({ ...result, isError: true });
};

/**
 * 화면 상태의 `imageIds` 를 이 세션의 그림 파일로 바꾼다. 실물 턴이 사람의 그림 첨부와 같은 길로 모델에 그림을 보낸다.
 *
 * ⚠ 이 세션의 파일(사람이 말에 붙인 것 · 화면이 올린 것)에 있는 번호만 받는다. 앱이 지어 낸 번호나 다른 세션의 파일은 버린다. 그림이 아닌
 *    파일도 버린다. 같은 파일은 한 번만 싣는다.
 */
export const widgetImages = (contexts: ReadonlyArray<AppContext>, files: ReadonlyArray<SessionFile>): ReadonlyArray<Attachment> =>
{
    const wanted = new Set(contexts.flatMap((context) => context.images ?? []));

    return files.filter((file) => wanted.has(file.fileId) && isImageType(file.mediaType)).map((file): Attachment => ({ kind: "image", name: file.name, mediaType: file.mediaType, size: file.size, path: file.path }));
};

/** 앱이 준 글을 프레임 안에 넣을 수 있게 바꿔 적는다. 글에 `</app-context>` 가 있어도 프레임을 닫지 못한다 */
const escapeFrame = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const isInput = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 실물 턴이 시작할 때 접근 토큰이 이만큼은 남아 있게 갱신한다. 턴 하나가 실행되는 동안 토큰이 끝나지 않게 한다 */
const TURN_MARGIN_MS = 10 * 60 * 1000;

const AUTH_FAILURES: ReadonlySet<string> = new Set(["auth-required", "needs-reconnect", "insufficient-scope"]);

/** 모델이 호출할 때 MCP 요청에 실을 머리. 세션을 읽는 키와, 금고에 토큰이 있으면 `Authorization` */
export const modelHeaders = (appId: string, sessionId: string, tenantId: string, token: string | undefined): Readonly<Record<string, string>> => ({
    ...grantHeaders(sessionGrant(appId, sessionId, tenantId)),
    ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
});

/**
 * 턴 하나의 앱. 앱마다 토큰을 맞추고 도구 목록을 읽어 화면 프레임이 있는 도구를 찾는다. 닿지 않는 앱은 화면 없이 도구만 넘기고, 인증에서
 * 막힌 앱(연결하지 않음 · 다시 연결 · 범위 모자람)은 넘기지 않는다.
 */
/** 스토어의 목록이 보류한 도구의 이름. 거를 것이 없으면 서버를 호출하지 않는다 */
const heldTools = async (app: AppManifest, config: KernelConfig, policies: ToolPolicies): Promise<ReadonlyArray<string>> =>
{
    const shown = await toolFilterOf(app, config, policies);

    if (shown === undefined)
    {
        return [];
    }

    // ⚠ 조직이 「막기」로 정한 도구는 서버의 도구 목록을 읽지 못해도 늘 막는다(실패 시 열리지 않는다). 보류는 목록이 있어야 알 수 있다.
    const blocked = Object.entries(policies).filter(([, policy]) => policy === "block").map(([tool]) => tool);
    const all = await withClient(app, config, async (client) => listAllTools(client)).catch(loggedAs(`앱의 도구 목록을 읽지 못했어요(${app.id})`, []));

    return [...new Set([...blocked, ...all.map((tool) => tool.name).filter((name) => !shown(name))])];
};

/**
 * 앱 서버를 그 턴에 곧바로 실을지(`alwaysLoad`). 아니면 도구 검색 뒤로 미룬다.
 *
 * - 부른 쪽이 `eager` 로 준 앱만 곧바로 싣는다. 사람이 `@` 로 선택한 앱을 싣던 DM 의 길은 걷었다(2026-11-17).
 * - 그 밖은 자리와 상관없이 모두 미룬다. 채널이 조직이 설치한 것을 모두 싣기 때문이다(2026-11-11, `toggles.ts`).
 */
export const alwaysLoadOf = (appId: string, where: { readonly eager: ReadonlySet<string> }): boolean => where.eager.has(appId);

export const appTurn = async (apps: ReadonlyArray<AppManifest>, sessionId: string, context: RunContext, config: KernelConfig, loading: { readonly eager: ReadonlySet<string> } = { eager: new Set() }): Promise<AppTurn> =>
{
    const catalogs = await Promise.all(apps.map(async (app) =>
    {
        const bearer = await bearerFor(app, config, { marginMs: TURN_MARGIN_MS });
        const listed = await appToolList(app, config);
        const connection = await toolConnection(app, config);

        return { app, token: bearer.kind === "token" ? bearer.token : undefined, connection, blocked: !listed.ok && AUTH_FAILURES.has(listed.reason), tools: listed.ok ? listed.value : [], policies: await toolPermissionsOf(app.id, config) };
    }));
    const usable = catalogs.filter((catalog) => !catalog.blocked);
    const held = (await Promise.all(usable.map(async ({ app, policies }) => (await heldTools(app, config, policies)).map((name) => appToolName(app.id, name))))).flat();
    const entries = new Map(usable.flatMap(({ app, tools }) => tools.map((tool): readonly [string, AppToolEntry] =>
    {
        const template = templateOf(tool.meta);

        return [appToolName(app.id, tool.name), { appId: app.id, tool, ...(template === undefined ? {} : { template }) }];
    })));
    const templates = new Map([...entries].flatMap(([name, entry]): ReadonlyArray<readonly [string, Template]> =>
        (entry.template === undefined ? [] : [[name, { appId: entry.appId, tool: entry.tool, template: entry.template }]])));
    const watch = widgetWatcher(templates);
    const calls = callWatcher(entries);
    const appOfCall = new Map<string, { readonly app: AppManifest; readonly tool: string }>();
    const appsById = new Map(usable.map(({ app, connection }) => [app.id, { app, connection }]));

    // ⚠ 모델이 호출한 앱 도구의 결과에 도전이 실려 오면 금고에 적는다. 턴을 붙잡지 않게 기다리지 않는다
    const challenged = (event: SessionEvent, raw: unknown): void =>
    {
        if (event.kind === "tool.called")
        {
            const entry = entries.get(event.name);
            const found = entry === undefined ? undefined : appsById.get(entry.appId);

            if (found !== undefined && entry !== undefined)
            {
                appOfCall.set(event.toolUseId, { app: found.app, tool: entry.tool.name });
            }

            return;
        }

        const call = event.kind === "tool.returned" && event.isError ? appOfCall.get(event.toolUseId) : undefined;
        const challenge = call === undefined || event.kind !== "tool.returned" ? undefined : toolChallenge(raw, event.toolUseId);

        // ⚠ 범위가 모자라면 그 도구만 막는다. 다음 턴부터 그 도구가 모델의 맥락에서 빠지고, 같은 앱의 다른 도구는 그대로다
        if (call !== undefined && challenge !== undefined)
        {
            const { app, tool } = call;

            void settleChallenge(app, config, challenge, appsById.get(app.id)?.connection.connected === true, tool).catch((error: unknown) => console.error(`[kernel] 앱의 도전을 적지 못했어요(${app.id})`, error));
        }
    };
    const descriptions = new Map<string, Promise<string | undefined>>();
    const installations = await myInstallations(config);
    const servers = Object.fromEntries(usable.map(({ app, token }): [string, McpHttpServerConfig] =>
        [app.id, { type: "http", url: app.server.url, headers: { ...modelHeaders(app.id, sessionId, config.tenantId, token) }, alwaysLoad: alwaysLoadOf(app.id, loading) }]));
    const note = connectionNote(installations, new Set(Object.keys(servers)));

    return {
        context: {
            ...context,
            emit: (event, raw) =>
            {
                context.emit(event, raw);
                challenged(event, raw);

                for (const extra of [...calls.onEvent(event), ...watch(event, raw)])
                {
                    context.emit(extra);
                }
            },
        },
        servers,
        allowedTools: usable.flatMap(({ app, tools, connection, policies }) => autoAllowedTools(app.id, tools, connection, policies)),
        // ⚠ 조직이 「승인 필요」로 정한 도구는 도구 목록을 읽지 못한 턴에도 묻는다. 서버는 그대로 실리고 SDK 가 따로 도구를 찾기 때문이다(실패 시 열리지 않는다)
        alwaysAsk: [...new Set(usable.flatMap(({ app, tools, connection, policies }) => [...askedTools(app.id, tools, connection, policies), ...persistedAsks(app.id, policies)]))],
        disallowedTools: [...held, ...usable.flatMap(({ app, tools, connection }) => hiddenTools(app.id, tools, connection))],
        observe: (raw) =>
        {
            for (const extra of calls.onMessage(raw))
            {
                context.emit(extra);
            }
        },
        prepareInput: async (toolName, input) =>
        {
            const entry = entries.get(toolName);

            if (entry === undefined || fileParamsOf(entry.tool.meta).length === 0 || !isInput(input))
            {
                return undefined;
            }

            const resolved = await resolveToolFiles(sessionId, entry.tool.meta, input, config);

            return resolved === undefined ? { deny: "넘길 파일을 이 세션에서 찾지 못했어요. 파일을 다시 업로드해 주세요." } : { input: resolved };
        },
        afterTool: async (toolName) =>
        {
            const entry = entries.get(toolName);

            if (entry?.template === undefined)
            {
                return undefined;
            }

            const uri = entry.template.uri;
            const described = descriptions.get(uri) ?? appResource(entry.appId, uri, config).then((read) => (read.ok ? widgetDescriptionOf(read.value.meta) : undefined));

            descriptions.set(uri, described);

            const text = await described;

            return text === undefined ? undefined : `<widget-description app="${entry.appId}">\n${escapeFrame(text)}\n</widget-description>`;
        },
        ...(note === undefined ? {} : { note }),
        unconnected: catalogs.filter((catalog) => catalog.blocked).map(({ app }) => app.id),
        tools: Object.fromEntries(usable.map(({ app, tools }) => [app.id, tools.map((tool) => tool.name)])),
    };
};

/**
 * 화면이 붙인 문맥을 모델에 보낼 글 앞에 붙인다. 사람이 적은 글(`user.said`)은 그대로 둔다.
 *
 * ⚠ 문맥의 글은 앱이 정한 것이라 바꿔 적는다(`escapeFrame`). 앱 번호는 매니페스트가 소문자 · 숫자 · 하이픈으로 좁혔다.
 */
export const withAppContext = (text: string, contexts: ReadonlyArray<AppContext>): string =>
    contexts.length === 0
        ? text
        : [...contexts.map((context) =>
        {
            // ⚠ 화면 상태의 modelContent(ChatGPT)는 문맥과 다른 프레임으로 싣는다. 모델이 어느 쪽에서 온 글인지 가릴 수 있게 한다
            const tag = context.source === "state" ? "widget-state" : "app-context";
            // ⚠ 화면 상태의 그림(imageIds)은 그림 블록으로 따로 간다(`widgetImages`). 프레임에는 몇 장인지만 적는다
            const images = (context.images ?? []).length === 0 ? "" : ` images="${(context.images ?? []).length}"`;

            return `<${tag} app="${context.appId}"${images}>\n${escapeFrame(context.text)}\n</${tag}>`;
        }), text].join("\n\n");

/**
 * 앱 도구의 훅이 돌려줄 것. PreToolUse 면 파일 칸을 채운 넣은 값(`updatedInput`)이나 거절, PostToolUse 면 화면의 설명(`additionalContext`).
 *
 * ⚠ 에이전트 정의가 늘 묻기로 둔 도구면 넣은 값을 고치면서도 묻기를 지킨다. 고칠 것이 없으면 `undefined` 를 돌려 호출하는 쪽의 규칙을 따른다.
 */
export const appHookOutput = async (name: string, input: unknown, apps: Pick<AppTurn, "prepareInput" | "afterTool"> | undefined, ask: boolean, askReason: string = "고용한 에이전트의 도구 권한이 늘 묻기예요.") =>
{
    if (apps === undefined || !isInput(input) || typeof input.tool_name !== "string")
    {
        return undefined;
    }

    if (name === "PreToolUse")
    {
        const prepared = await apps.prepareInput(input.tool_name, input.tool_input);

        if (prepared === undefined)
        {
            return undefined;
        }

        return "deny" in prepared
            ? { hookSpecificOutput: { hookEventName: "PreToolUse" as const, permissionDecision: "deny" as const, permissionDecisionReason: prepared.deny } }
            : { hookSpecificOutput: { hookEventName: "PreToolUse" as const, updatedInput: { ...prepared.input }, ...(ask ? { permissionDecision: "ask" as const, permissionDecisionReason: askReason } : {}) } };
    }

    if (name === "PostToolUse")
    {
        const extra = await apps.afterTool(input.tool_name);

        return extra === undefined ? undefined : { hookSpecificOutput: { hookEventName: "PostToolUse" as const, additionalContext: extra } };
    }

    return undefined;
};
