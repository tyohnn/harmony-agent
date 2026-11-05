/**
 * 화면 틀. 앱의 도구가 가리키는 `ui://` 리소스(HTML)와 그것을 띄울 때 지킬 것.
 *
 * ⚠ **두 표준을 함께 읽는다.** MCP Apps(`_meta.ui.resourceUri`, mime `text/html;profile=mcp-app`)를 먼저 보고, 없으면
 *    ChatGPT 의 `_meta["openai/outputTemplate"]`(mime `text/html+skybridge`)을 본다. OpenAI 문서도 MCP Apps 의 열쇠를 정본으로,
 *    `openai/outputTemplate` 를 호환 별칭으로 적는다(2026-11 문서).
 * ⚠ 틀이 어디서 왔는지(`flavor`)는 기록과 화면의 표시에만 쓴다. 호스트는 어느 쪽이든 MCP Apps 다리와 `window.openai` 를 함께 준다.
 * ⚠ CSP 를 적지 않은 화면은 밖으로 나가는 연결을 모두 막는다(MCP Apps 명세의 기본값). 적은 도메인만 열고 더 열지 않는다.
 */
export const MCP_APP_MIME = "text/html;profile=mcp-app";

export const SKYBRIDGE_MIME = "text/html+skybridge";

/**
 * 창이 앱에 세션을 읽는 열쇠를 실어 주는 `_meta` 의 이름. 모양은 `{ id, token, messagesUrl }` 이다.
 * 화면에는 도구 답의 `_meta` 로, 화면이 부른 도구에는 도구 호출의 `_meta` 로 간다.
 */
export const SESSION_META = "os-playground/session";

export type WidgetFlavor = "mcp-app" | "openai";

export interface WidgetTemplate
{
    readonly uri: string;
    readonly flavor: WidgetFlavor;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const field = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);

const uiUri = (value: unknown): string | undefined => (typeof value === "string" && value.startsWith("ui://") ? value : undefined);

const strings = (value: unknown): ReadonlyArray<string> => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/** 도구 설명의 `_meta` 에서 화면 틀을 찾는다. 없으면 그 도구는 글로만 답한다 */
export const templateOf = (toolMeta: unknown): WidgetTemplate | undefined =>
{
    const standard = uiUri(field(field(toolMeta, "ui"), "resourceUri")) ?? uiUri(field(toolMeta, "ui/resourceUri"));

    if (standard !== undefined)
    {
        return { uri: standard, flavor: "mcp-app" };
    }

    const openai = uiUri(field(toolMeta, "openai/outputTemplate"));

    return openai === undefined ? undefined : { uri: openai, flavor: "openai" };
};

/** 리소스의 mime 이 말하는 틀. 둘 다 아니면 도구가 가리킨 열쇠를 따른다 */
export const flavorOf = (mimeType: string | undefined, fallback: WidgetFlavor): WidgetFlavor =>
{
    if (mimeType === SKYBRIDGE_MIME)
    {
        return "openai";
    }

    return mimeType?.replace(/\s/g, "") === MCP_APP_MIME ? "mcp-app" : fallback;
};

/**
 * 화면에서 부를 수 있는 도구인가. MCP Apps 의 `visibility` 에 `app` 이 있어야 하고, 적지 않았으면 기본값(`["model", "app"]`)이다.
 *
 * ⚠ ChatGPT 의 옛 열쇠 `openai/widgetAccessible` 은 보지 않는다. 기본값이 `false` 라 그것을 따르면 MCP Apps 의 기본값과 어긋나고,
 *    ChatGPT 용 앱은 화면에서 부르는 도구에 이미 `true` 를 적는다.
 */
export const widgetCallable = (toolMeta: unknown): boolean =>
{
    const visibility = field(field(toolMeta, "ui"), "visibility");

    return !Array.isArray(visibility) || strings(visibility).includes("app");
};

/** 모델이 보는 도구인가. MCP Apps 의 `visibility` 에 `model` 이 있어야 하고, 적지 않았으면 기본값(`["model", "app"]`)이다 */
export const modelVisible = (toolMeta: unknown): boolean =>
{
    const visibility = field(field(toolMeta, "ui"), "visibility");

    return !Array.isArray(visibility) || strings(visibility).includes("model");
};

/** CSP 의 도메인 자리에 들어갈 수 있는 값. `;` 나 공백으로 지시문을 끼워 넣지 못하게 모양을 좁힌다 */
const ORIGIN = /^(https?|wss?):\/\/[a-z0-9.*-]+(:\d+)?$/i;

const origins = (value: unknown): ReadonlyArray<string> => strings(value).filter((item) => ORIGIN.test(item));

/** 리소스의 `_meta` 로 CSP 를 짓는다. MCP Apps 의 `ui.csp` 와 ChatGPT 의 옛 `openai/widgetCSP`(snake_case)를 함께 읽는다 */
export const cspOf = (resourceMeta: unknown): string =>
{
    const standard = field(field(resourceMeta, "ui"), "csp");
    const legacy = field(resourceMeta, "openai/widgetCSP");
    const connect = [...origins(field(standard, "connectDomains")), ...origins(field(legacy, "connect_domains"))];
    const resource = [...origins(field(standard, "resourceDomains")), ...origins(field(legacy, "resource_domains"))];
    const frame = [...origins(field(standard, "frameDomains")), ...origins(field(legacy, "frame_domains"))];
    const base = origins(field(standard, "baseUriDomains"));
    const list = (values: ReadonlyArray<string>, empty: string): string => (values.length === 0 ? empty : values.join(" "));
    const extra = resource.length === 0 ? "" : ` ${resource.join(" ")}`;

    return [
        "default-src 'none'",
        `script-src 'self' 'unsafe-inline'${extra}`,
        `style-src 'self' 'unsafe-inline'${extra}`,
        `img-src 'self' data:${extra}`,
        `font-src 'self'${extra}`,
        `media-src 'self' data:${extra}`,
        `connect-src ${list(connect, "'none'")}`,
        `frame-src ${list(frame, "'none'")}`,
        `base-uri 'self'${base.length === 0 ? "" : ` ${base.join(" ")}`}`,
        "object-src 'none'",
    ].join("; ");
};

export type DisplayMode = "inline" | "fullscreen" | "pip";

export interface GlobalsInput
{
    readonly input: Readonly<Record<string, unknown>>;
    /** 도구의 답(MCP 의 CallToolResult 모양) */
    readonly result: unknown;
    readonly state: unknown;
    readonly theme: "light" | "dark";
    readonly displayMode: DisplayMode;
    readonly maxHeight: number;
    readonly locale: string;
}

/**
 * `window.openai` 에 처음 싣는 값. ChatGPT 의 문서가 적은 이름 그대로다.
 *
 * ⚠ `toolOutput` 은 답의 `structuredContent`, `toolResponseMetadata` 는 답의 `_meta` 다. 없으면 `null` 이다.
 */
export const openAiGlobals = (input: GlobalsInput): Readonly<Record<string, unknown>> => ({
    toolInput: input.input,
    toolOutput: field(input.result, "structuredContent") ?? null,
    toolResponseMetadata: field(input.result, "_meta") ?? null,
    widgetState: input.state ?? null,
    theme: input.theme,
    displayMode: input.displayMode,
    maxHeight: input.maxHeight,
    locale: input.locale,
    userAgent: { device: { type: "desktop" }, capabilities: { hover: true, touch: false } },
    safeArea: { insets: { top: 0, bottom: 0, left: 0, right: 0 } },
    view: { mode: input.displayMode === "inline" ? "inline" : "modal" },
});
