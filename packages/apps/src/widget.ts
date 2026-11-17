/**
 * 화면 프레임. 앱의 도구가 가리키는 `ui://` 리소스(HTML)와 그것을 표시할 때 지킬 것.
 *
 * ⚠ **두 표준을 함께 읽는다.** MCP Apps(`_meta.ui.resourceUri`, mime `text/html;profile=mcp-app`)를 먼저 보고, 없으면
 *    ChatGPT 의 `_meta["openai/outputTemplate"]`(mime `text/html+skybridge`)을 본다. OpenAI 문서도 MCP Apps 의 키를 정본으로,
 *    `openai/outputTemplate` 를 호환 별칭으로 적는다(2026-11 문서).
 * ⚠ 프레임이 어디서 왔는지(`flavor`)는 기록과 화면의 표시에만 쓴다. 호스트는 어느 쪽이든 MCP Apps 다리와 `window.openai` 를 함께 준다.
 * ⚠ CSP 를 적지 않은 화면은 밖으로 나가는 연결을 모두 막는다(MCP Apps 명세의 기본값). 적은 도메인만 열고 더 열지 않는다.
 */
export const MCP_APP_MIME = "text/html;profile=mcp-app";

export const SKYBRIDGE_MIME = "text/html+skybridge";

/**
 * 셸이 앱에 세션을 읽는 키를 담아 주는 `_meta` 의 이름. 모양은 `{ id, token, messagesUrl }` 이다.
 * 화면에는 도구 답의 `_meta` 로, 화면이 호출한 도구에는 도구 호출의 `_meta` 로 간다.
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

/** 도구 설명의 `_meta` 에서 화면 프레임을 찾는다. 없으면 그 도구는 텍스트로만 답한다 */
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

/** 리소스의 mime 이 말하는 프레임. 둘 다 아니면 도구가 가리킨 키를 따른다 */
export const flavorOf = (mimeType: string | undefined, fallback: WidgetFlavor): WidgetFlavor =>
{
    if (mimeType === SKYBRIDGE_MIME)
    {
        return "openai";
    }

    return mimeType?.replace(/\s/g, "") === MCP_APP_MIME ? "mcp-app" : fallback;
};

/**
 * 화면에서 호출할 수 있는 도구인가. MCP Apps 의 `visibility` 에 `app` 이 있어야 하고, 적지 않았으면 기본값(`["model", "app"]`)이다.
 *
 * ⚠ ChatGPT 의 옛 키 `openai/widgetAccessible` 은 보지 않는다. 기본값이 `false` 라 그것을 따르면 MCP Apps 의 기본값과 어긋나고,
 *    ChatGPT 용 앱은 화면에서 호출하는 도구에 이미 `true` 를 적는다.
 */
export const widgetCallable = (toolMeta: unknown): boolean =>
{
    const visibility = field(field(toolMeta, "ui"), "visibility");

    return !Array.isArray(visibility) || strings(visibility).includes("app");
};

/**
 * 모델이 보는 도구인가. MCP Apps 의 `visibility` 에 `model` 이 있어야 하고, 적지 않았으면 기본값(`["model", "app"]`)이다.
 *
 * ⚠ `ui.visibility` 를 적지 않은 도구는 ChatGPT 의 옛 이름 `openai/visibility` 를 본다. `"private"` 는 `["app"]` 과 같아서 모델에게
 *    숨기고 화면에서만 호출한다(OpenAI 레퍼런스: 기본값은 `"public"`, 새 앱은 `ui.visibility` 를 쓰라고 한다). 둘 다 적었으면 표준을 따른다.
 */
export const modelVisible = (toolMeta: unknown): boolean =>
{
    const visibility = field(field(toolMeta, "ui"), "visibility");

    if (Array.isArray(visibility))
    {
        return strings(visibility).includes("model");
    }

    return field(toolMeta, "openai/visibility") !== "private";
};

/**
 * CSP 의 도메인 위치에 들어갈 수 있는 값. `;` 나 공백으로 지시문을 끼워 넣지 못하게 모양을 좁힌다. 와일드카드는 맨 앞 이름
 * 하나(`https://*.example.com`)만 받는다. `http://*` 처럼 모든 호스트를 여는 값은 버린다.
 */
const ORIGIN = /^(https?|wss?):\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$/i;

/**
 * 화면이 적어도 열지 않는 출처. 셸의 출처(`origins`)와 화면 출처들의 꼬리(`hostSuffix`)다.
 *
 * ⚠ 셸의 API 는 로그인이 없는 로컬 테넌트의 것이라, 화면이 셸의 출처나 다른 화면의 출처로 요청을 보내면 막을 방법이 이 CSP 뿐이다.
 *    화면의 출처로 온 요청은 셸의 라우트에 닿지 못하게 막아 두지만(`apps/shell/next.config.ts` 의 rewrites) 여기서도 한 번 더 거른다.
 */
export interface CspGuard
{
    readonly origins: ReadonlyArray<string>;
    readonly hostSuffix?: string;
}

interface Source
{
    readonly host: string;
    readonly wildcard: boolean;
    readonly port?: string;
}

const sourceOf = (entry: string): Source | undefined =>
{
    const match = /^[a-z]+:\/\/(\*\.)?([^:/]+)(?::(\d+))?/i.exec(entry);

    return match === null || match[2] === undefined ? undefined : { host: match[2].toLowerCase(), wildcard: match[1] !== undefined, ...(match[3] === undefined ? {} : { port: match[3] }) };
};

/** `host` 가 원천의 호스트에 들어가는가. 와일드카드면 그 아래의 이름도 들어간다 */
const covers = (source: Source, host: string): boolean => source.host === host || (source.wildcard && host.endsWith(`.${source.host}`));

const blocked = (entry: string, guard: CspGuard): boolean =>
{
    const source = sourceOf(entry);

    if (source === undefined)
    {
        return true;
    }

    const suffix = guard.hostSuffix?.toLowerCase();
    const underSuffix = suffix !== undefined && (source.host === suffix || source.host.endsWith(`.${suffix}`) || covers(source, suffix));
    const isHost = guard.origins.some((origin) =>
    {
        const target = sourceOf(origin);

        return target !== undefined && covers(source, target.host) && source.port === target.port;
    });

    return underSuffix || isHost;
};

const NO_GUARD: CspGuard = { origins: [] };

/**
 * 리소스의 `_meta` 로 CSP 를 짓는다. MCP Apps 의 `ui.csp` 와 ChatGPT 의 옛 `openai/widgetCSP`(snake_case)를 함께 읽는다.
 *
 * ⚠ 셸의 출처와 화면 출처들은 앱이 적어도 열지 않는다(`CspGuard`).
 */
export const cspOf = (resourceMeta: unknown, guard: CspGuard = NO_GUARD): string =>
{
    const origins = (value: unknown): ReadonlyArray<string> => strings(value).filter((item) => ORIGIN.test(item) && !blocked(item, guard));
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

/** 화면이 표시될 때 모델에 보일 화면의 설명(ChatGPT 의 `openai/widgetDescription`). 모델이 화면에 이미 보이는 것을 다시 말하지 않게 한다 */
export const widgetDescriptionOf = (resourceMeta: unknown): string | undefined =>
{
    const text = field(resourceMeta, "openai/widgetDescription");

    return typeof text === "string" && text.trim() !== "" ? text.trim() : undefined;
};

/** 도구가 실행되는 동안과 끝난 뒤에 대화에 보일 텍스트(ChatGPT 의 `openai/toolInvocation/invoking` · `invoked`). 64자까지 받는다 */
export const invocationTextOf = (toolMeta: unknown, phase: "invoking" | "invoked"): string | undefined =>
{
    const text = field(toolMeta, `openai/toolInvocation/${phase}`);

    return typeof text === "string" && text.trim() !== "" ? text.trim().slice(0, 64) : undefined;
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
 * `window.openai` 에 처음 담는 값. ChatGPT 의 문서가 적은 이름 그대로다.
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
    // ⚠ `view` 는 모달(`requestModal`)로 연 화면인지를 말한다. 크게 보기 · 작은 패널은 표시 방식(`displayMode`)이고 모달이 아니다
    view: { mode: "inline" },
});
