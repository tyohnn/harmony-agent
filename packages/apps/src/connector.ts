import { Option, Schema } from "effect";

import { validAppId, type AppManifest, type AppPermission } from "./manifest";
import { canonicalResource } from "./oauth-discovery";

/**
 * 커넥터 등록부(7c-1). 커넥터는 등록한 원격 MCP 서버 하나이고, 조직의 경계를 지나는 전역 객체다
 * (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`).
 *
 * ⚠ **주소 하나에 커넥터 하나다.** 등록부는 정준 주소(`connectorKey`)로 겹침을 막는다. 주소 프레임이 있으면 프레임이 키다.
 * ⚠ **커넥터는 묶음 없이도 설치된다(스킬 없는 앱).** 설치는 `connectorManifest` 로 지은 매니페스트를 지금의 설치 길로 넘긴다. 그래서 동의 · 금고 ·
 *    세션 · 구독의 길을 다시 짓지 않는다.
 * ⚠ **주소 프레임(`variables`)은 운영 카탈로그와 사설 앱에만 허용한다.** 개발자가 등록하는 커넥터는 주소 하나다(`readConnectorRegistration`).
 * ⚠ 비밀은 여기에 두지 않는다. 운영 커넥터의 클라이언트 비밀은 커널이 서버의 환경 변수에서 읽는다(`platformSecretEnv`).
 */
export const ConnectorOwner = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("platform") }),
    Schema.Struct({ kind: Schema.Literal("publisher"), publisherId: Schema.String }),
]);

export type ConnectorOwner = typeof ConnectorOwner.Type;

/**
 * 사람이 연결하는 방식. 실물 Claude 처럼 커넥터는 모두 원격 MCP 서버이고, 연결은 로그인(`oauth`, 7b-2 의 길: 미리 받은 번호 → CIMD → 동적 등록)
 * 하나이거나 연결이 필요 없는 것(`none`) 둘뿐이다(`docs/decisions/2026-11-18-커넥터는-원격-MCP-이고-연결은-로그인-하나다.md`).
 *
 * ⚠ 2026-11-18 전에는 사람이 붙여 넣은 API 키(`api_key`, `oauth` 의 `apiKey: true`)도 받았다. DB 에 남은 그 줄은 `readConnectorAuth` 로 읽는다.
 */
export const ConnectorAuth = Schema.Union([
    Schema.Struct({ type: Schema.Literal("none") }),
    Schema.Struct({ type: Schema.Literal("oauth"), clientId: Schema.optionalKey(Schema.String) }),
]);

export type ConnectorAuth = typeof ConnectorAuth.Type;

/** 2026-11-18 전에 DB 에 적힌 인증의 모양. 키만 받던 줄과 키도 받던 OAuth 줄이 있다 */
const StoredConnectorAuth = Schema.Union([
    Schema.Struct({ type: Schema.Literal("none") }),
    Schema.Struct({ type: Schema.Literal("oauth"), clientId: Schema.optionalKey(Schema.String), apiKey: Schema.optionalKey(Schema.Boolean) }),
    Schema.Struct({ type: Schema.Literal("api_key") }),
]);

const decodeStoredAuth = Schema.decodeUnknownOption(StoredConnectorAuth);

/**
 * DB(Postgres 의 `os.connector.auth` jsonb · 파일 DB 의 `connectors`)에 적힌 인증을 지금 모양으로 읽는다. 옛 `api_key` 는 로그인으로 읽고
 * `oauth` 의 `apiKey` 칸은 버린다. 읽지 못하는 값도 로그인으로 본다.
 * ⚠ 읽지 못하는 값을 `none` 으로 읽지 않는다. 지켜지는 서버를 「연결이 필요 없음」으로 세우면 사람이 연결할 자리가 사라진다.
 */
export const readConnectorAuth = (stored: unknown): ConnectorAuth =>
{
    const decoded = decodeStoredAuth(stored);

    if (Option.isNone(decoded) || decoded.value.type === "api_key")
    {
        return { type: "oauth" };
    }

    if (decoded.value.type === "none")
    {
        return { type: "none" };
    }

    return decoded.value.clientId === undefined ? { type: "oauth" } : { type: "oauth", clientId: decoded.value.clientId };
};

/** 주소 프레임의 변수 하나. `{이름}` 으로 프레임에 들어간다 */
export const UrlVariable = Schema.Struct({
    name: Schema.String,
    label: Schema.String,
    description: Schema.optionalKey(Schema.String),
    required: Schema.Boolean,
});

export type UrlVariable = typeof UrlVariable.Type;

export type ConnectorStatus = "registered" | "verified" | "broken";

/** 로고 경로의 모양. 창의 `/connector-logos/` 아래 svg 하나다(바깥 주소를 받지 않는다) */
export const validLogoPath = (path: string): boolean => /^\/connector-logos\/[a-z0-9-]+\.svg$/.test(path);

export interface Connector
{
    /** `conn_` 로 시작한다. 카탈로그는 `conn_<슬러그>` 로 늘 같다 */
    readonly id: string;
    /** 스토어 주소와 설치한 앱 번호. 앱 번호 규칙(`validAppId`)을 지난다. 게시 뒤에는 바꾸지 않는다 */
    readonly slug: string;
    readonly name: string;
    readonly description?: string;
    /** 서버 주소. 변수가 있으면 프레임(`{이름}`)이다 */
    readonly url: string;
    readonly variables?: ReadonlyArray<UrlVariable>;
    readonly owner: ConnectorOwner;
    readonly auth: ConnectorAuth;
    readonly category?: string;
    readonly docsUrl?: string;
    /** 로고. 창의 정적 파일 경로(`/connector-logos/<이름>.svg`)이고 운영 카탈로그만 둔다. 없으면 화면은 이름의 첫 글자로 선다 */
    readonly logo?: string;
    readonly status: ConnectorStatus;
    /**
     * 도메인 소유를 마지막으로 확인한 때. 한 번 서면 비우지 않는다: 다시 확인하다 토큰이 사라지면 상태만 `registered` 로 돌아가고 커넥터는 그 프로필의 것으로
     * 남는다(남이 가져가지 못한다). 제출의 조건은 상태 `verified` 다
     */
    readonly verifiedAt?: string;
    /** 도전 토큰을 둘 origin(`readChallengeBase` 를 지난 것). 없으면 서버 주소의 origin 이다 */
    readonly challengeBase?: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export type NewConnector = Omit<Connector, "createdAt" | "updatedAt"> & { readonly now: string };

/** 스캔한 도구 하나. 주석은 서버가 적은 그대로다 */
export interface ScannedTool
{
    readonly name: string;
    readonly title?: string;
    readonly description?: string;
    readonly annotations?: { readonly title?: string; readonly readOnlyHint?: boolean; readonly destructiveHint?: boolean; readonly openWorldHint?: boolean };
    /** 도구 설명이 화면 프레임을 가리키는가 */
    readonly widget: boolean;
}

export type ScanIssue =
    | { readonly kind: "unreachable" }
    | { readonly kind: "auth-unreadable" }
    | { readonly kind: "missing-title"; readonly tool: string }
    | { readonly kind: "missing-hint"; readonly tool: string; readonly hint: "readOnlyHint" | "destructiveHint" | "openWorldHint" }
    | { readonly kind: "duplicate-tool"; readonly tool: string };

/** 스캔 한 번의 결과. 덧붙이기만 하고 마지막 것을 읽는다 */
export interface ConnectorScan
{
    readonly connectorId: string;
    readonly at: string;
    /** 서버가 답했는가(401 도 답이다) */
    readonly reachable: boolean;
    /** 두드려 읽은 인증. 401 이면 `oauth`, 답하면 `none` 이다 */
    readonly auth: "none" | "oauth" | "unknown";
    /** 도구 목록을 읽었는가. 지켜지는 서버는 연결하기 전에는 읽지 못한다 */
    readonly listed: boolean;
    readonly tools: ReadonlyArray<ScannedTool>;
    /** 서버가 MCP Events 를 알렸는가(설치하면 `agent.wake` 를 청한다) */
    readonly events: boolean;
    readonly issues: ReadonlyArray<ScanIssue>;
}

const ID = /^conn_[a-z0-9_-]{2,64}$/;

export const validConnectorId = (id: string): boolean => ID.test(id);

const VARIABLE = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;

/** 비운 선택 변수의 자리표. 채운 뒤 그 쿼리 쌍을 통째로 뺀다 */
const EMPTY = "__os_playground_empty__";

const parse = (url: string): URL | undefined =>
{
    try
    {
        return new URL(url);
    }
    catch
    {
        return undefined;
    }
};

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** https 이거나 루프백의 http 인 서버 주소인가. 사설 앱 · e2e 의 본보기 앱은 루프백이다 */
export const serverUrlAllowed = (url: string): boolean =>
{
    const parsed = parse(url);

    return parsed !== undefined && parsed.username === "" && parsed.password === "" && parsed.hash === ""
        && (parsed.protocol === "https:" || (parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname)));
};

/** 프레임의 변수 이름들. 나온 턴이고 겹치지 않는다 */
export const templateVariables = (template: string): ReadonlyArray<string> => [...new Set([...template.matchAll(VARIABLE)].map((match) => match[1] ?? ""))];

/** 프레임의 변수를 가린 주소. 프레임의 모양(origin · 경로)을 재는 데 쓴다 */
const blanked = (template: string): string => template.replace(VARIABLE, "x");

/**
 * 등록부의 키. 같은 서버의 주소는 끝의 슬래시와 호스트의 대소문자가 달라도 같은 키다. 프레임이면 프레임을 정준 주소처럼 다듬는다.
 * 읽지 못하는 주소는 `undefined` 다.
 */
export const connectorKey = (url: string): string | undefined =>
{
    if (templateVariables(url).length === 0)
    {
        return canonicalResource(url);
    }

    const shape = parse(blanked(url));
    const at = url.indexOf("://");

    if (shape === undefined || at === -1 || (shape.protocol !== "https:" && shape.protocol !== "http:"))
    {
        return undefined;
    }

    const rest = url.slice(at + 3);
    const cut = rest.search(/[/?]/);
    const host = cut === -1 ? rest : rest.slice(0, cut);
    const tail = cut === -1 ? "" : rest.slice(cut);

    return `${shape.protocol}//${host.toLowerCase()}${tail.replace(/\/+(?=\?|$)/, "")}`;
};

export type FillResult = { readonly ok: true; readonly url: string } | { readonly ok: false; readonly reason: "missing" | "invalid" | "escaped"; readonly variable?: string };

/**
 * 프레임의 변수를 채워 설치 주소를 짓는다. 변수가 없으면 주소 그대로다.
 *
 * ⚠ 값은 주소의 한 마디로만 들어간다(`encodeURIComponent`). 채운 주소는 프레임의 origin 을 벗어나지 못한다. 값으로 다른 호스트를 가리키게 두면
 *    사람의 토큰이 남의 서버로 간다.
 * ⚠ 필수가 아닌 변수를 비우면 그 변수가 든 쿼리 쌍을 통째로 뺀다. 경로에 든 변수는 비울 수 없다.
 */
export const fillUrl = (connector: Pick<Connector, "url" | "variables">, values: Readonly<Record<string, string>>): FillResult =>
{
    let url = connector.url;

    for (const name of templateVariables(connector.url))
    {
        const declared = connector.variables?.find((variable) => variable.name === name);
        const value = (values[name] ?? "").trim();

        if (value === "" && declared?.required !== false)
        {
            return { ok: false, reason: "missing", variable: name };
        }

        if (value.length > 200)
        {
            return { ok: false, reason: "invalid", variable: name };
        }

        url = url.replaceAll(`{${name}}`, value === "" ? EMPTY : encodeURIComponent(value));
    }

    const filled = parse(url);
    const shape = parse(blanked(connector.url));

    if (filled === undefined || !serverUrlAllowed(url) || filled.pathname.includes(EMPTY))
    {
        return { ok: false, reason: "invalid" };
    }

    if (shape === undefined || filled.origin !== shape.origin)
    {
        return { ok: false, reason: "escaped" };
    }

    for (const [key, value] of [...filled.searchParams])
    {
        if (value === EMPTY)
        {
            filled.searchParams.delete(key);
        }
    }

    return { ok: true, url: filled.toString() };
};

/**
 * 커넥터로 지은 매니페스트(스킬 없는 앱). 앱 번호는 커넥터의 슬러그다.
 *
 * ⚠ 권한은 비어 있고, 서버가 MCP Events 를 알렸으면 `agent.wake` 만 청한다. 대화 읽기 · 메모리 · 드라이브는 우리 확장을 아는 묶음만 청한다.
 * ⚠ 미리 받은 클라이언트 번호는 `oauth.clientId` 로 간다. 비밀은 싣지 않는다.
 */
export const connectorManifest = (connector: Connector, url: string, scan?: Pick<ConnectorScan, "events">): AppManifest =>
{
    const permissions: Array<AppPermission> = scan?.events === true ? ["agent.wake"] : [];
    const clientId = connector.auth.type === "oauth" ? connector.auth.clientId : undefined;

    return {
        id: connector.slug,
        name: connector.name,
        ...(connector.description === undefined ? {} : { description: connector.description }),
        server: { url },
        permissions,
        ...(clientId === undefined ? {} : { oauth: { clientId } }),
    };
};

/** 사람이 연결하는 방식. 로그인 하나뿐이다 */
export type ConnectMethod = "oauth";

/** 사람이 선택할 수 있는 연결 방식(빈 목록이거나 로그인 하나). 등록부가 `none` 이어도 마지막 스캔(`scanned`)이 로그인(401)을 읽었으면 로그인이다(2026-11-18) */
export const connectMethods = (auth: ConnectorAuth, scanned?: ConnectorScan["auth"]): ReadonlyArray<ConnectMethod> => (auth.type === "none" && scanned !== "oauth" ? [] : ["oauth"]);

/** 운영 커넥터의 클라이언트 비밀을 읽을 환경 변수의 이름. 슬러그의 하이픈은 밑줄이다 */
export const platformSecretEnv = (slug: string): string => `KERNEL_OAUTH_SECRET_${slug.toUpperCase().replaceAll("-", "_")}`;

const HINTS = ["readOnlyHint", "destructiveHint", "openWorldHint"] as const;

/**
 * 도구 목록의 검사. 도구마다 제목(`title` 이나 주석의 `title`)이 있고 세 힌트가 호출되언으로 적혀 있어야 한다. 이름이 겹치면 든다.
 * ChatGPT 와 Claude 의 제출 검사와 같은 기준이다.
 */
export const toolIssues = (tools: ReadonlyArray<ScannedTool>): ReadonlyArray<ScanIssue> =>
{
    const seen = new Set<string>();
    const issues: Array<ScanIssue> = [];

    for (const tool of tools)
    {
        if (seen.has(tool.name))
        {
            issues.push({ kind: "duplicate-tool", tool: tool.name });
        }

        seen.add(tool.name);

        if ((tool.title ?? tool.annotations?.title ?? "").trim() === "")
        {
            issues.push({ kind: "missing-title", tool: tool.name });
        }

        for (const hint of HINTS)
        {
            if (typeof tool.annotations?.[hint] !== "boolean")
            {
                issues.push({ kind: "missing-hint", tool: tool.name, hint });
            }
        }
    }

    return issues;
};

/** 두드린 답의 상태로 읽은 인증. 0 은 연결할 수 없음이다 */
export const authOfStatus = (status: number): ConnectorScan["auth"] => (status === 401 ? "oauth" : status >= 200 && status < 500 && status !== 0 ? "none" : "unknown");

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** 서버가 준 도구 한 줄을 스캔의 줄로 읽는다. 화면 프레임은 MCP Apps 와 ChatGPT 의 자리를 함께 본다 */
export const scannedTool = (tool: { readonly name: string; readonly title?: string; readonly description?: string; readonly annotations?: unknown; readonly _meta?: unknown }): ScannedTool =>
{
    const annotations = isRecord(tool.annotations) ? tool.annotations : {};
    const meta = isRecord(tool._meta) ? tool._meta : {};
    const ui = isRecord(meta.ui) ? meta.ui : {};
    const hints = Object.fromEntries(HINTS.flatMap((hint) => (typeof annotations[hint] === "boolean" ? [[hint, annotations[hint]]] : [])));
    const annotationTitle = text(annotations.title);

    return {
        name: tool.name,
        ...(tool.title === undefined ? {} : { title: tool.title }),
        ...(tool.description === undefined ? {} : { description: tool.description }),
        ...(Object.keys(hints).length === 0 && annotationTitle === undefined ? {} : { annotations: { ...hints, ...(annotationTitle === undefined ? {} : { title: annotationTitle }) } }),
        widget: typeof ui.resourceUri === "string" || typeof meta["openai/outputTemplate"] === "string",
    };
};

export type ChallengeBaseRead = { readonly ok: true; readonly origin: string } | { readonly ok: false; readonly reason: string };

const IP_HOST = /^(\d{1,3}(\.\d{1,3}){3}|\[.*\])$/;

/**
 * 도전 주소로 올라가지 못하는 공용 접미사. 그 아래를 남남이 나눠 쓰는 도메인이라 그 뿌리를 쥐었다는 것이 그 아래 서버의 주인이라는 증명이 되지 않는다.
 * 공용 접미사 목록(PSL) 전체가 아니라 흔한 국가 2단계와 호스팅의 짧은 목록이다(도메인 패키지에 바깥 라이브러리를 넣지 않는다).
 */
const PUBLIC_SUFFIXES: ReadonlySet<string> = new Set([
    "co.uk", "org.uk", "ac.uk", "gov.uk", "co.jp", "ne.jp", "or.jp", "co.kr", "or.kr", "ne.kr", "go.kr", "ac.kr",
    "com.au", "net.au", "org.au", "com.br", "com.cn", "com.tw", "co.nz", "co.in",
    "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev", "herokuapp.com", "fly.dev", "onrender.com",
    "web.app", "firebaseapp.com", "appspot.com", "cloudfront.net", "amazonaws.com", "azurewebsites.net", "blogspot.com",
    "ngrok.io", "ngrok-free.app", "glitch.me", "repl.co", "surge.sh", "now.sh", "deno.dev", "supabase.co",
]);

const HTTPS_ONLY = "토큰을 둘 주소는 https로 시작해야 해요.";

/**
 * 도전 주소(Challenge Base URL)를 읽는다. ChatGPT 와 같이 MCP 서버의 호스트이거나 점 경계로 끝이 맞는 상위 호스트의 origin 이고 경로는 버린다.
 *
 * ⚠ https 만 받는다. 서버 주소와 같은 호스트일 때만 그 주소의 스킴(개발의 http)을 따른다. IP 주소와 localhost 는 서버와 같은 호스트일 때만 받는다.
 * ⚠ 포트는 서버 주소와 같거나, 상위 호스트면 기본 포트여도 된다. 같은 호스트의 다른 포트를 쥔 사람이 확인을 지나지 못하게 한다.
 * ⚠ 상위 호스트는 개발자가 그 상위 도메인을 쥐었다는 증명이다. 점이 없는 호스트(`com`)와 공용 접미사(`co.uk` · `github.io`)로는 올라가지 않는다.
 */
export const readChallengeBase = (serverUrl: string, base: string): ChallengeBaseRead =>
{
    const server = parse(blanked(serverUrl));
    const given = parse(base.trim());

    if (server === undefined || given === undefined)
    {
        return { ok: false, reason: "주소 형식이 맞지 않아요. https://example.com 처럼 적어 주세요." };
    }

    const host = given.hostname.toLowerCase();
    const serverHost = server.hostname.toLowerCase();

    if (host === serverHost)
    {
        if (given.protocol !== "https:" && given.protocol !== server.protocol)
        {
            return { ok: false, reason: HTTPS_ONLY };
        }

        return given.port === server.port ? { ok: true, origin: given.origin } : { ok: false, reason: "토큰을 둘 주소의 포트는 서버 주소와 같아야 해요." };
    }

    if (given.protocol !== "https:")
    {
        return { ok: false, reason: HTTPS_ONLY };
    }

    if (IP_HOST.test(host) || host === "localhost" || !host.includes(".") || !serverHost.endsWith(`.${host}`))
    {
        return { ok: false, reason: "서버 주소와 같은 도메인이거나 그 상위 도메인이어야 해요." };
    }

    if (PUBLIC_SUFFIXES.has(host))
    {
        return { ok: false, reason: "여럿이 나눠 쓰는 도메인(예: github.io)에는 둘 수 없어요. 내 도메인을 적어 주세요." };
    }

    return given.port === "" || given.port === server.port ? { ok: true, origin: given.origin } : { ok: false, reason: "토큰을 둘 주소의 포트는 서버 주소와 같아야 해요." };
};

/** 도전 토큰을 둘 자리. 선택한 도전 주소나 커넥터 호스트의 뿌리다(ChatGPT 의 `/.well-known/openai-apps-challenge` 와 같은 모양) */
export const challengeUrl = (url: string, base?: string): string | undefined =>
{
    const chosen = base === undefined ? undefined : readChallengeBase(url, base);
    const parsed = parse(blanked(url));
    const origin = chosen?.ok === true ? chosen.origin : parsed?.origin;

    return origin === undefined ? undefined : `${origin}/.well-known/os-playground-challenge`;
};

/** 받은 글이 발급한 토큰과 같은가. 앞뒤 공백과 끝의 줄바꿈은 견주지 않는다 */
export const challengeMatches = (body: string, token: string): boolean => token !== "" && body.trim() === token;

export type RegistrationInput = { readonly url: string; readonly name: string; readonly slug: string; readonly description?: string; readonly category?: string; readonly docsUrl?: string };

export type RegistrationRead = { readonly ok: true; readonly value: RegistrationInput } | { readonly ok: false; readonly reason: string };

const Registration = Schema.Struct({
    url: Schema.String,
    name: Schema.String,
    slug: Schema.String,
    description: Schema.optionalKey(Schema.String),
    category: Schema.optionalKey(Schema.String),
    docsUrl: Schema.optionalKey(Schema.String),
});

const decodeRegistration = Schema.decodeUnknownOption(Registration);

/**
 * 개발자가 등록하는 커넥터의 칸을 읽는다. 읽지 못하면 이유를 해요체로 돌려준다(창구가 그대로 답한다).
 *
 * ⚠ 개발자의 주소에는 프레임을 받지 않는다. 사람마다 다른 주소는 운영 카탈로그와 사설 앱에만 연다.
 */
export const readConnectorRegistration = (input: unknown): RegistrationRead =>
{
    const decoded = decodeRegistration(input);

    if (Option.isNone(decoded))
    {
        return { ok: false, reason: "주소 · 이름 · 슬러그를 적어 주세요." };
    }

    const value = { ...decoded.value, url: decoded.value.url.trim(), name: decoded.value.name.trim(), slug: decoded.value.slug.trim() };

    if (templateVariables(value.url).length > 0)
    {
        return { ok: false, reason: "주소에 변수({…})를 쓸 수 없어요. 서버 주소 하나를 적어 주세요." };
    }

    if (!serverUrlAllowed(value.url))
    {
        return { ok: false, reason: "서버 주소는 https 로 시작해야 해요." };
    }

    if (value.name === "" || value.name.length > 60)
    {
        return { ok: false, reason: "이름은 1자에서 60자 사이로 적어 주세요." };
    }

    if (!validAppId(value.slug))
    {
        return { ok: false, reason: "슬러그는 영문 소문자로 시작하고 소문자 · 숫자 · 하이픈만 써요." };
    }

    if (value.docsUrl !== undefined && value.docsUrl !== "" && !serverUrlAllowed(value.docsUrl))
    {
        return { ok: false, reason: "문서 주소는 https 로 시작해야 해요." };
    }

    return { ok: true, value };
};

/** 커넥터를 누가 고칠 수 있는가. 운영 커넥터는 아무 개발자도 고치지 못한다 */
export const ownsConnector = (connector: Pick<Connector, "owner">, publisherId: string | undefined): boolean =>
    publisherId !== undefined && connector.owner.kind === "publisher" && connector.owner.publisherId === publisherId;
