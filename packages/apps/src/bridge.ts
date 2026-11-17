import { readAnchor, readAnchorRect, type AnchorRect, type WidgetAnchor, type WidgetPin } from "./comment";
import type { DisplayMode } from "./widget";

/**
 * 호스트 다리. 화면(iframe)이 `postMessage` 로 보낸 JSON-RPC 를 호스트가 할 일 하나로 옮긴다.
 *
 * ⚠ **다리는 하나다.** MCP Apps 화면은 이 메시지를 바로 보내고, ChatGPT 화면의 `window.openai` 는 셸이 넣어 준 흉내가 같은
 *    메시지로 바꿔 보낸다(`callTool` → `tools/call`, `sendFollowUpMessage` → `ui/message`, `requestDisplayMode` →
 *    `ui/request-display-mode`, `openExternal` → `ui/open-link`, `notifyIntrinsicHeight` → `ui/notifications/size-changed`).
 *    MCP Apps 에 없는 것(`setWidgetState` · `requestClose`)만 `openai/` 이름으로 온다.
 * ⚠ 메서드 이름과 칸은 MCP Apps 명세(2026-01-26)의 것이다. 잘못된 칸은 명세처럼 `-32000` 오류와 그 영어 문구로 답한다.
 * ⚠ 응답(`result` · `error`)은 동작이 아니다. 호스트가 화면에 보내는 요청은 `ui/resource-teardown` 하나이고 그 답을 기다리지 않는다.
 * ⚠ ChatGPT 의 파일 · 모달(`uploadFile` · `getFileDownloadUrl` · `selectFiles` · `requestModal`)도 흉내가 `openai/` 이름의 요청으로
 *    보낸다(7b). 화면이 선택한 파일의 바이트는 흉내가 base64 로 읽어 담는다. 다리의 메시지가 항상 JSON 이도록 한다.
 * ⚠ ChatGPT 의 `setOpenInAppUrl` 과 화면 안의 주소 이동(`openai/navigation`, 호스트가 보내는 `openai/navigate` 의 절대 깊이)도 `openai/` 이름이다. MCP Apps
 *    명세(초안)에는 주소 이동 · 앱에서 열기 · 되돌아올 곳에 해당하는 메시지가 없다. `openExternal` 의 `redirectUrl` 은 `ui/open-link` 의
 *    `_meta["openai/redirectUrl"]` 로 담는다.
 * ⚠ 화면의 `tools/call` 에 `_meta.progressToken` 이 있으면 호스트가 진행 알림(`notifications/progress`)을 보낸다. 화면이
 *    `notifications/cancelled` 를 보내면 그 요청을 멈춘다(MCP 의 취소).
 */
export const PROTOCOL_VERSION = "2026-01-26";

export const DISPLAY_MODES: ReadonlyArray<DisplayMode> = ["inline", "fullscreen", "pip"];

/** 화면이 댓글의 고정점을 스스로 선택한다고 적는 칸(`appCapabilities.experimental` 의 키) */
export const COMMENTS_CAPABILITY = "os-playground/comments";

export type RequestId = string | number;

export type HostAction =
    | { readonly kind: "initialize"; readonly id: RequestId; readonly displayModes: ReadonlyArray<DisplayMode>; readonly selfAnchoring: boolean }
    | { readonly kind: "initialized" }
    | { readonly kind: "ping"; readonly id: RequestId }
    | { readonly kind: "call-tool"; readonly id: RequestId; readonly name: string; readonly arguments: Readonly<Record<string, unknown>>; readonly progressToken?: RequestId }
    | { readonly kind: "list-tools"; readonly id: RequestId }
    | { readonly kind: "list-resources"; readonly id: RequestId }
    | { readonly kind: "list-templates"; readonly id: RequestId }
    | { readonly kind: "cancel"; readonly requestId: RequestId }
    | { readonly kind: "upload-file"; readonly id: RequestId; readonly name: string; readonly mimeType: string; readonly data: string }
    | { readonly kind: "file-url"; readonly id: RequestId; readonly fileId: string }
    | { readonly kind: "select-files"; readonly id: RequestId }
    | { readonly kind: "request-modal"; readonly id: RequestId; readonly template?: string; readonly params?: unknown }
    | { readonly kind: "read-resource"; readonly id: RequestId; readonly uri: string }
    | { readonly kind: "send-message"; readonly id: RequestId; readonly text: string }
    | { readonly kind: "model-context"; readonly id: RequestId; readonly text: string }
    | { readonly kind: "display-mode"; readonly id: RequestId; readonly mode: DisplayMode }
    | { readonly kind: "open-link"; readonly id: RequestId; readonly url: string; readonly redirect?: true }
    | { readonly kind: "open-in-app"; readonly href?: string }
    | { readonly kind: "navigation"; readonly depth: number }
    | { readonly kind: "set-state"; readonly state: unknown }
    | { readonly kind: "close"; readonly id?: RequestId }
    | { readonly kind: "size"; readonly height?: number }
    | { readonly kind: "log" }
    | { readonly kind: "anchor"; readonly anchor: WidgetAnchor; readonly rect: AnchorRect }
    | { readonly kind: "pin-open"; readonly threadId: string; readonly rect?: AnchorRect }
    | { readonly kind: "comments-ready" }
    | { readonly kind: "pins-offscreen"; readonly count: number }
    | { readonly kind: "invalid"; readonly id: RequestId; readonly message: string }
    | { readonly kind: "unknown"; readonly id?: RequestId; readonly method: string };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const isId = (value: unknown): value is RequestId => typeof value === "string" || typeof value === "number";

const isMode = (value: unknown): value is DisplayMode => DISPLAY_MODES.some((mode) => mode === value);

const WEB_URL = /^https?:\/\//;

/** 텍스트 블록만 이어 붙인다. 블록이 하나만 와도(명세의 예) 배열처럼 읽는다 */
const textOf = (content: unknown): string =>
{
    const blocks = Array.isArray(content) ? content : content === undefined ? [] : [content];

    return blocks.flatMap((block) => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? [block.text] : [])).join("\n");
};

const requestAction = (id: RequestId, method: string, params: Readonly<Record<string, unknown>>): HostAction =>
{
    switch (method)
    {
        case "ui/initialize":
        {
            const capabilities = isRecord(params.appCapabilities) ? params.appCapabilities : {};
            const modes = Array.isArray(capabilities.availableDisplayModes) ? capabilities.availableDisplayModes.filter(isMode) : [];
            // ⚠ 스스로 선택하는 화면(os-playground/comments)이면 심은 스크립트가 대신 선택하지도 핀을 세우지도 않는다
            const selfAnchoring = isRecord(capabilities.experimental) && isRecord(capabilities.experimental[COMMENTS_CAPABILITY]);

            return { kind: "initialize", id, displayModes: modes, selfAnchoring };
        }
        case "ping":
            return { kind: "ping", id };
        case "tools/call":
        {
            const token = isRecord(params._meta) && isId(params._meta.progressToken) ? params._meta.progressToken : undefined;

            return typeof params.name === "string"
                ? { kind: "call-tool", id, name: params.name, arguments: isRecord(params.arguments) ? params.arguments : {}, ...(token === undefined ? {} : { progressToken: token }) }
                : { kind: "invalid", id, message: "Invalid tool call" };
        }
        case "tools/list":
            return { kind: "list-tools", id };
        case "resources/list":
            return { kind: "list-resources", id };
        case "resources/templates/list":
            return { kind: "list-templates", id };
        case "openai/uploadFile":
            return typeof params.name === "string" && typeof params.data === "string"
                ? { kind: "upload-file", id, name: params.name, mimeType: typeof params.mimeType === "string" && params.mimeType !== "" ? params.mimeType : "application/octet-stream", data: params.data }
                : { kind: "invalid", id, message: "Invalid file" };
        case "openai/getFileDownloadUrl":
            return typeof params.fileId === "string" && params.fileId !== "" ? { kind: "file-url", id, fileId: params.fileId } : { kind: "invalid", id, message: "Invalid file id" };
        case "openai/selectFiles":
            return { kind: "select-files", id };
        case "openai/requestModal":
            return params.template === undefined || (typeof params.template === "string" && params.template.startsWith("ui://"))
                ? { kind: "request-modal", id, ...(typeof params.template === "string" ? { template: params.template } : {}), ...(params.params === undefined ? {} : { params: params.params }) }
                : { kind: "invalid", id, message: "Invalid template" };
        case "resources/read":
            return typeof params.uri === "string" ? { kind: "read-resource", id, uri: params.uri } : { kind: "invalid", id, message: "Invalid resource" };
        case "ui/message":
        {
            const text = textOf(params.content);

            return text.trim() === "" ? { kind: "invalid", id, message: "Invalid message format" } : { kind: "send-message", id, text };
        }
        case "ui/update-model-context":
        {
            const structured = isRecord(params.structuredContent) ? JSON.stringify(params.structuredContent) : "";

            return { kind: "model-context", id, text: [textOf(params.content), structured].filter((part) => part !== "").join("\n") };
        }
        case "ui/request-display-mode":
            return isMode(params.mode) ? { kind: "display-mode", id, mode: params.mode } : { kind: "invalid", id, message: "Invalid display mode" };
        case "ui/open-link":
        {
            // ⚠ 되돌아올 곳은 window.openai.openExternal 이 `_meta` 로 청할 때만 붙인다. MCP Apps 의 ui/open-link 에는 그런 칸이 없다
            const redirect = isRecord(params._meta) && params._meta["openai/redirectUrl"] === true;

            return typeof params.url === "string" && WEB_URL.test(params.url) ? { kind: "open-link", id, url: params.url, ...(redirect ? { redirect: true as const } : {}) } : { kind: "invalid", id, message: "Invalid URL" };
        }
        case "openai/requestClose":
            return { kind: "close", id };
        default:
            return { kind: "unknown", id, method };
    }
};

const notificationAction = (method: string, params: Readonly<Record<string, unknown>>): HostAction =>
{
    switch (method)
    {
        case "ui/notifications/initialized":
            return { kind: "initialized" };
        case "ui/notifications/size-changed":
            return typeof params.height === "number" ? { kind: "size", height: params.height } : { kind: "size" };
        case "openai/setWidgetState":
            return { kind: "set-state", state: params.state };
        case "openai/requestClose":
        case "ui/notifications/request-teardown":
            return { kind: "close" };
        case "notifications/cancelled":
            return isId(params.requestId) ? { kind: "cancel", requestId: params.requestId } : { kind: "unknown", method };
        case "notifications/message":
            return { kind: "log" };
        case "openai/setOpenInAppUrl":
            return typeof params.href === "string" && WEB_URL.test(params.href) ? { kind: "open-in-app", href: params.href } : { kind: "open-in-app" };
        case "openai/navigation":
            return typeof params.depth === "number" && Number.isInteger(params.depth) && params.depth >= 0 ? { kind: "navigation", depth: params.depth } : { kind: "unknown", method };
        case "os/anchor":
        {
            const anchor = readAnchor(params.anchor);
            const rect = readAnchorRect(params.rect);

            return anchor === undefined || rect === undefined ? { kind: "unknown", method } : { kind: "anchor", anchor, rect };
        }
        case "os/pin-open":
        {
            const rect = readAnchorRect(params.rect);

            return typeof params.threadId === "string" && params.threadId !== "" ? { kind: "pin-open", threadId: params.threadId, ...(rect === undefined ? {} : { rect }) } : { kind: "unknown", method };
        }
        case "os/comments-ready":
            return { kind: "comments-ready" };
        case "os/pins-offscreen":
            return typeof params.count === "number" && Number.isInteger(params.count) && params.count >= 0 ? { kind: "pins-offscreen", count: params.count } : { kind: "unknown", method };
        default:
            return { kind: "unknown", method };
    }
};

/** 화면이 보낸 메시지 하나를 읽는다. JSON-RPC 요청이나 알림이 아니면 `undefined` */
export const readAction = (data: unknown): HostAction | undefined =>
{
    if (!isRecord(data) || data.jsonrpc !== "2.0" || typeof data.method !== "string")
    {
        return undefined;
    }

    const params = isRecord(data.params) ? data.params : {};

    return isId(data.id) ? requestAction(data.id, data.method, params) : notificationAction(data.method, params);
};

/** 바꿀 표시 방식. 화면이 받는다고 한 방식(비었으면 모두)과 호스트의 방식 셋에 있어야 바꾸고, 아니면 지금 방식을 돌려준다 */
export const nextMode = (requested: DisplayMode, accepted: ReadonlyArray<DisplayMode>, current: DisplayMode): DisplayMode =>
    accepted.length === 0 || accepted.includes(requested) ? requested : current;

const modesIn = (value: unknown): ReadonlyArray<DisplayMode> => (Array.isArray(value) ? value.filter(isMode) : []);

/**
 * 화면이 받는다고 적은 표시 방식. MCP Apps 화면은 `ui/initialize` 의 `appCapabilities.availableDisplayModes` 로 적고, ChatGPT
 * 화면은 리소스의 `_meta["openai/ui"].availableDisplayModes` 로 적는다. 앞의 것이 있으면 그것을 쓴다. 비었으면 적지 않은 것이다.
 */
export const acceptedModes = (fromInitialize: ReadonlyArray<DisplayMode> | undefined, resourceMeta: unknown): ReadonlyArray<DisplayMode> =>
{
    if (fromInitialize !== undefined && fromInitialize.length > 0)
    {
        return fromInitialize;
    }

    const openai = isRecord(resourceMeta) ? resourceMeta["openai/ui"] : undefined;

    return modesIn(isRecord(openai) ? openai.availableDisplayModes : undefined);
};

export interface HostContextInput
{
    readonly toolUseId: string;
    readonly tool: { readonly name: string; readonly description?: string; readonly inputSchema?: unknown };
    readonly theme: "light" | "dark";
    readonly displayMode: DisplayMode;
    readonly maxHeight: number;
    /** 칸의 너비. 사이드 패널에 선 화면이면 담고, 그때 `containerDimensions` 는 너비와 높이가 정해진 칸이다 */
    readonly width?: number;
    readonly locale: string;
    readonly timeZone?: string;
    /** 호스트가 iframe 의 `allow` 로 준 권한(`ui.permissions` 에서 아는 것만) */
    readonly permissions?: Readonly<Record<string, unknown>>;
}

export const hostContext = (input: HostContextInput): Readonly<Record<string, unknown>> => ({
    toolInfo: { id: input.toolUseId, tool: { name: input.tool.name, inputSchema: input.tool.inputSchema ?? { type: "object" }, ...(input.tool.description === undefined ? {} : { description: input.tool.description }) } },
    theme: input.theme,
    displayMode: input.displayMode,
    availableDisplayModes: DISPLAY_MODES,
    containerDimensions: input.width === undefined ? { maxHeight: input.maxHeight } : { width: input.width, height: input.maxHeight },
    locale: input.locale,
    ...(input.timeZone === undefined ? {} : { timeZone: input.timeZone }),
    platform: "web",
    userAgent: "os-playground",
});

/**
 * `ui/initialize` 의 답.
 *
 * ⚠ `experimental` 에 우리가 더 주는 것을 적는다. 화면 상태 저장(`openai/setWidgetState`)은 ChatGPT 에만 있던 것인데,
 *    여기서는 MCP Apps 화면도 `window.openai` 로 쓴다.
 */
export const initializeResult = (input: HostContextInput) => ({
    protocolVersion: PROTOCOL_VERSION,
    hostInfo: { name: "os-playground", version: "0.1.0" },
    hostCapabilities: {
        openLinks: {},
        serverTools: {},
        serverResources: {},
        logging: {},
        updateModelContext: { text: {}, structuredContent: {} },
        message: { text: {} },
        ...(input.permissions === undefined ? {} : { sandbox: { permissions: input.permissions } }),
        experimental: { "os-playground/widgetState": {} },
    },
    hostContext: hostContext(input),
});

export const notification = (method: string, params: unknown) => ({ jsonrpc: "2.0" as const, method, params });

export const reply = (id: RequestId, result: unknown) => ({ jsonrpc: "2.0" as const, id, result });

export const failure = (id: RequestId, code: number, message: string) => ({ jsonrpc: "2.0" as const, id, error: { code, message } });

/**
 * 화면을 내리기 전에 보내는 요청(MCP Apps 의 `ui/resource-teardown`). 화면이 저장할 것을 저장할 틈을 준다.
 *
 * ⚠ 호스트는 답을 기다리지 않는다. React 가 요소를 삭제하는 일을 늦출 수 없어서, 화면이 답하기 전에 iframe 이 사라질 수 있다.
 */
export const teardown = (id: RequestId) => ({ jsonrpc: "2.0" as const, id, method: "ui/resource-teardown", params: {} });

export const toolInput = (args: Readonly<Record<string, unknown>>) => notification("ui/notifications/tool-input", { arguments: args });

export const toolResult = (result: unknown) => notification("ui/notifications/tool-result", result);

/** 모델이 쓰는 중인 넣은 값. `tool-input` 을 보내기 전에만 보낸다 */
export const toolInputPartial = (args: Readonly<Record<string, unknown>>) => notification("ui/notifications/tool-input-partial", { arguments: args });

/** 도구가 끝나지 못했다(실패 · 거부 · 멈춤) */
export const toolCancelled = (reason: string) => notification("ui/notifications/tool-cancelled", { reason });

/** 화면이 호출한 도구의 진행. 화면이 준 progressToken 으로 보낸다 */
export const progress = (token: RequestId, value: number, total?: number, message?: string) =>
    notification("notifications/progress", { progressToken: token, progress: value, ...(total === undefined ? {} : { total }), ...(message === undefined ? {} : { message }) });

export const contextChanged = (changed: Readonly<Record<string, unknown>>) => notification("ui/notifications/host-context-changed", changed);

/** `window.openai` 흉내에게 바뀐 값을 알린다. 흉내는 받은 값을 담고 `openai:set_globals` 이벤트를 낸다 */
export const setGlobals = (globals: Readonly<Record<string, unknown>>) => notification("openai/set_globals", { globals });

/** 화면 안의 기록을 그 깊이로 옮긴다. 셸의 기록이 뒤로 · 앞으로 움직였을 때(「뒤로」 버튼 · 브라우저) 보낸다 */
export const navigate = (depth: number) => notification("openai/navigate", { depth });

/**
 * 댓글 모드를 켜고 끈다. 켠 동안만 화면에서 선택한 위치가 셸로 온다. `self` 면 화면이 스스로 선택하는 화면이라 심은 스크립트는 선택하지 않고
 * 화면에 이벤트(`os:comment-mode`)으로만 전한다.
 */
export const commentMode = (on: boolean, self: boolean) => notification("os/comment-mode", { on, self });

/** 화면 안에 세울 핀. 해결하지 않은 스레드의 것만 보낸다(`pinsOf`) */
export const showPins = (pins: ReadonlyArray<WidgetPin>) => notification("os/pins", { pins });
