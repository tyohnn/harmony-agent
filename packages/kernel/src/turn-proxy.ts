import { randomUUID } from "node:crypto";

import type { McpHttpServerConfig } from "@anthropic-ai/claude-agent-sdk";

import { guardedFetch, type FetchLike } from "./egress";
import { claimsOf, publicUrl, signedToken } from "./grants";

/**
 * 실행기 밖의 대리 창구(실행 구조 C-5). 실행기 안의 모델이 셸로 환경을 읽고 프로세스 목록을 볼 수 있으므로, 실행기에는 비밀을 두지 않는다.
 * 대신 차례마다 **짧게 사는 열쇠 하나**를 주고, 비밀이 드는 요청은 서버가 열쇠를 알아본 뒤 비밀을 붙여 대신 보낸다.
 *
 * ⚠ **대신 보내는 길은 둘이다.** 모델 호출(`/proxy/model/…`)은 Anthropic(또는 AI Gateway)으로, 앱 · 정의의 MCP 서버(`/proxy/apps/<이름>`)는 그 서버로
 *    간다. 앞은 Console 열쇠를, 뒤는 앱 API 의 열쇠(`grants.ts`)와 금고의 OAuth 토큰을 서버가 붙인다. 이 비밀들은 차례 명세에도, 실행기의 환경에도,
 *    `--mcp-config` 인자에도 실리지 않는다.
 * ⚠ **열쇠는 그 세션의 그 차례에만 듣는다.** 서명한 본문(`k: "proxy"`)에 세션 · 조직 · 차례를 싣고, 창구의 세션과 다르거나 차례가 끝나 장부에서 지워졌으면
 *    거절한다. 서명의 만료(`LIFETIME_MS`)는 차례를 지우지 못했을 때 열쇠가 듣는 시간을 줄인다. 앱의 열쇠 · `os` 열쇠와 종류 칸이 달라 서로의 창구에서 듣지 않는다.
 * ⚠ **앱 서버의 대리는 판정을 더하지 않는다.** 앱 도구는 앱 서버가 돌리고 권한은 훅과 승인이 지키므로, 열쇠를 가진 모델이 이 창구로 앱 서버를 직접 불러도
 *    예전에 머리의 열쇠를 읽어 부르던 것보다 더 얻는 것이 없다. 달라지는 것은 비밀이 실행기에 없다는 것(차례가 끝나면 열쇠가 죽는다는 것)이다.
 * ⚠ 장부는 이 프로세스의 메모리다. 창구와 차례가 같은 서버에서 돌아야 한다. `os` 창구의 장부는 장부의 표로 옮겼고(`system-tools/remote.ts`), 이 장부는
 *    비밀을 들고 있어 옮기는 방법을 따로 정한다.
 * ⚠ `KERNEL_TURN_PROXY=off` 면 열지 않는다(옛 길: 모델의 열쇠를 실행기의 환경으로, 앱의 열쇠를 MCP 머리로 준다). 창구에 닿지 못하는 곳에서 쓴다.
 */
const LIFETIME_MS = 6 * 60 * 60 * 1000;

const PROXY_KIND = "proxy";

/** 그 차례의 대리 열쇠를 실을 실행기의 환경 이름. MCP 머리에는 `${…}` 자리만 적고 클로드 코드가 채운다 */
export const PROXY_TOKEN_ENV = "OS_PLAYGROUND_PROXY_TOKEN";

const ANTHROPIC_URL = "https://api.anthropic.com";

export interface Upstream
{
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
}

export interface LiveProxy
{
    readonly turnId: string;
    readonly sessionId: string;
    readonly tenantId: string;
    readonly model: Upstream | undefined;
    readonly apps: ReadonlyMap<string, Upstream>;
}

const holder = globalThis as typeof globalThis & { osPlaygroundTurnProxies?: Map<string, LiveProxy> };

const liveProxies = (): Map<string, LiveProxy> =>
{
    holder.osPlaygroundTurnProxies ??= new Map();

    return holder.osPlaygroundTurnProxies;
};

/** 창구의 주소. 창의 라우트 `apps/shell/src/app/api/sessions/[id]/proxy/[...path]/route.ts` 와 같아야 한다 */
export const proxyUrl = (sessionId: string, env: NodeJS.ProcessEnv = process.env): string => `${publicUrl(env)}/api/sessions/${encodeURIComponent(sessionId)}/proxy`;

/** 서버가 가진 모델의 길(`config.sdkEnv`)에서 모델 호출이 향할 곳. 열쇠가 없으면 `undefined` 다 */
export const modelUpstream = (sdkEnv: Readonly<Record<string, string | undefined>>): Upstream | undefined =>
{
    const base = (sdkEnv.ANTHROPIC_BASE_URL ?? "") === "" ? ANTHROPIC_URL : (sdkEnv.ANTHROPIC_BASE_URL ?? "");
    const key = sdkEnv.ANTHROPIC_API_KEY ?? "";
    const token = sdkEnv.ANTHROPIC_AUTH_TOKEN ?? "";

    if (key !== "")
    {
        return { url: base.replace(/\/$/, ""), headers: { "x-api-key": key } };
    }

    return token === "" ? undefined : { url: base.replace(/\/$/, ""), headers: { authorization: `Bearer ${token}` } };
};

/** 대리 없이 모델의 열쇠를 실행기의 환경으로 줄 때의 이름들(`KERNEL_TURN_PROXY=off` 와 대리를 열지 않는 테스트) */
export const directModelEnv = (sdkEnv: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> =>
    Object.fromEntries(["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"].map((name): [string, string | undefined] => [name, sdkEnv[name]]).filter(([, value]) => value !== undefined));

/** 실행기가 받을 모델의 길. 대리가 있으면 짧은 대리 열쇠와 창구의 주소이고, 없으면 모델의 열쇠 그대로다 */
export const modelEnvOf = (sdkEnv: Readonly<Record<string, string | undefined>>, proxy: OpenedProxy | undefined): Readonly<Record<string, string | undefined>> =>
    proxy === undefined ? directModelEnv(sdkEnv) : proxy.env;

/** 대리 창구 뒤로 옮긴 서버를 창구의 것으로 바꾼다. `own`(시스템 도구의 `os` 서버)은 제 열쇠가 따로 있어 건드리지 않는다 */
export const behindProxy = (servers: Readonly<Record<string, McpHttpServerConfig>>, proxy: OpenedProxy | undefined, own: Readonly<Record<string, McpHttpServerConfig>> = {}): Record<string, McpHttpServerConfig> =>
    Object.fromEntries(Object.entries(servers).map(([name, server]) => [name, own[name] === undefined ? (proxy?.servers[name] ?? server) : server]));

export interface OpenedProxy
{
    /** 실행기의 환경에 더할 것. 모델의 길(`ANTHROPIC_*`)과 MCP 머리의 자리(`PROXY_TOKEN_ENV`)다. 짧은 열쇠는 여기에만 있다 */
    readonly env: Readonly<Record<string, string>>;
    /** 명세에 실을 MCP 서버. 머리가 있던 서버는 대리 창구를 가리키고 머리에는 열쇠 자리만 적는다. 머리가 없던 서버는 그대로다 */
    readonly servers: Readonly<Record<string, McpHttpServerConfig>>;
    /** 차례를 장부에서 지운다. 그 뒤로 이 차례의 열쇠는 듣지 않는다 */
    readonly release: () => void;
}

export interface ProxyTurn
{
    readonly sessionId: string;
    readonly tenantId: string;
    /** 서버가 가진 모델의 길(`config.sdkEnv`) */
    readonly sdkEnv: Readonly<Record<string, string | undefined>>;
    /** 정의 · 설치한 앱의 MCP 서버(`os` 서버는 넣지 않는다. 그 열쇠는 따로 있다) */
    readonly servers: Readonly<Record<string, McpHttpServerConfig>>;
}

const isHttp = (server: McpHttpServerConfig): server is McpHttpServerConfig & { readonly headers: Readonly<Record<string, string>> } =>
    server.headers !== undefined && Object.keys(server.headers).length > 0;

/**
 * 차례 하나의 대리를 열고 실행기에 줄 것을 낸다. 머리가 있던 MCP 서버(앱 API 의 열쇠 · OAuth 토큰이 든 서버)만 창구 뒤로 옮긴다.
 *
 * ⚠ 이름이 길 조각이 되므로 퍼센트 인코딩한다. 같은 이름의 서버는 하나뿐이다(`toolOptions` 가 합친다).
 */
export const openProxy = (turn: ProxyTurn, now: Date = new Date(), env: NodeJS.ProcessEnv = process.env): OpenedProxy =>
{
    const turnId = randomUUID();
    const token = signedToken({ k: PROXY_KIND, s: turn.sessionId, t: turn.tenantId, u: turnId, e: now.getTime() + LIFETIME_MS });
    const model = modelUpstream(turn.sdkEnv);
    const behind = Object.entries(turn.servers).filter(([, server]) => isHttp(server));
    const apps = new Map(behind.map(([name, server]): [string, Upstream] => [name, { url: server.url, headers: server.headers ?? {} }]));
    const root = proxyUrl(turn.sessionId, env);

    liveProxies().set(turnId, { turnId, sessionId: turn.sessionId, tenantId: turn.tenantId, model, apps });

    return {
        env: {
            [PROXY_TOKEN_ENV]: token,
            ...(model === undefined ? {} : { ANTHROPIC_BASE_URL: `${root}/model`, ANTHROPIC_AUTH_TOKEN: token, ANTHROPIC_API_KEY: "" }),
        },
        servers: Object.fromEntries(behind.map(([name, server]): [string, McpHttpServerConfig] =>
            [name, { ...server, url: `${root}/apps/${encodeURIComponent(name)}`, headers: { authorization: `Bearer \${${PROXY_TOKEN_ENV}}` } }])),
        release: () =>
        {
            liveProxies().delete(turnId);
        },
    };
};

/** 창구에 들어온 열쇠가 가리키는 도는 차례. 서명이 틀리거나 끝났거나 다른 세션의 열쇠거나 끝난 차례면 `undefined` 다 */
export const proxyTurnOf = (sessionId: string, authorization: string | null, now: Date = new Date()): LiveProxy | undefined =>
{
    const token = /^Bearer\s+(.+)$/i.exec(authorization ?? "")?.[1];
    const claims = token === undefined ? undefined : claimsOf(token, now);

    if (claims === undefined || claims.k !== PROXY_KIND || claims.s !== sessionId || typeof claims.u !== "string")
    {
        return undefined;
    }

    const turn = liveProxies().get(claims.u);

    return turn !== undefined && turn.sessionId === sessionId && turn.tenantId === claims.t ? turn : undefined;
};

/**
 * 위로 보내는 요청 머리의 허용 목록. 실행기가 보낸 인증 머리 · 쿠키 · 서버의 망이 붙인 머리(`x-forwarded-*` · `x-vercel-*` 등)는 보내지 않고 비밀은 서버가 붙인다.
 * 모델 길(Anthropic 의 SDK 가 싣는 `anthropic-*` · `x-app` · `x-stainless-*`)과 MCP 길(`mcp-*` · `last-event-id`)이 쓰는 것만 둔다.
 */
const FORWARDED = /^(accept|content-type|user-agent|last-event-id|idempotency-key|mcp-.+|anthropic-.+|x-app|x-stainless-.+)$/i;

/** 돌려보내지 않는 답의 머리. `fetch` 가 몸을 이미 풀어서 길이와 인코딩이 맞지 않는다 */
const ANSWER_WITHHELD = /^(content-encoding|content-length|transfer-encoding|connection|keep-alive|set-cookie)$/i;

/** 모델 길에서 닿는 끝점. 같은 열쇠가 닿는 다른 끝점(파일 · 일괄 처리 등)은 열지 않는다 */
const MODEL_ROUTES: ReadonlyArray<{ readonly method: string; readonly path: RegExp }> = [
    { method: "POST", path: /^v1\/messages(\/count_tokens)?$/ },
    { method: "GET", path: /^v1\/models(\/[^/]+)?$/ },
];

const UNAUTHORIZED = { error: "이 대화의 대리 열쇠가 아니에요. 차례가 끝났거나 다른 대화의 열쇠예요." };

/** 실행기의 요청을 서버의 비밀을 붙여 위로 보내고 답을 그대로 흘려보낸다(스트림 포함) */
export const forward = async (url: string, request: Request, secrets: Readonly<Record<string, string>>, send: FetchLike = guardedFetch): Promise<Response> =>
{
    const headers = new Headers();

    request.headers.forEach((value, name) =>
    {
        if (FORWARDED.test(name))
        {
            headers.set(name, value);
        }
    });

    for (const [name, value] of Object.entries(secrets))
    {
        headers.set(name, value);
    }

    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    let upstream: Response;

    try
    {
        // ⚠ 서버가 보내는 요청이므로 앱 서버의 주소도 밖으로 나가는 다른 요청처럼 사설 · 루프백 주소를 막고(`egress.ts`) 넘겨주기는 따라가지 않는다.
        //    넘겨주기로 서버 안쪽을 부르게 해 그 답을 실행기의 모델에게 돌려주는 길을 닫는다
        upstream = await send(url, { method: request.method, headers, signal: request.signal, redirect: "error", ...(hasBody ? { body: request.body, duplex: "half" } : {}) });
    }
    catch (error)
    {
        if (request.signal.aborted)
        {
            return new Response(null, { status: 499 });
        }

        console.error("[kernel] 대리 창구가 위로 보내지 못했어요", error);

        return Response.json({ error: "대리 창구가 위 서버에 닿지 못했어요." }, { status: 502 });
    }

    const answered = new Headers();

    upstream.headers.forEach((value, name) =>
    {
        if (!ANSWER_WITHHELD.test(name))
        {
            answered.set(name, value);
        }
    });

    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: answered });
};

const search = (request: Request): string => new URL(request.url).search;

/**
 * 대리 창구 하나. `path` 는 `/proxy` 뒤의 조각이다: `["model", "v1", "messages"]` 는 모델로, `["apps", "<이름>"]` 은 그 MCP 서버로 간다.
 * 열쇠가 그 세션의 도는 차례를 가리키지 않으면 위로 아무것도 보내지 않고 401 이다.
 */
export const answerProxy = async (sessionId: string, path: ReadonlyArray<string>, request: Request, now: Date = new Date(), send: FetchLike = guardedFetch): Promise<Response> =>
{
    const turn = proxyTurnOf(sessionId, request.headers.get("authorization"), now);

    if (turn === undefined)
    {
        return Response.json(UNAUTHORIZED, { status: 401 });
    }

    const [kind, ...rest] = path;

    if (kind === "model" && turn.model !== undefined)
    {
        // ⚠ 모델에게 보내는 길은 허용한 끝점뿐이다(`MODEL_ROUTES`). `..` 같은 조각으로 위 서버의 다른 자리를 부르지 못하게 한다
        const route = rest.join("/");

        if (rest.some((part) => part === ".." || part === "." || part === "") || !MODEL_ROUTES.some((allowed) => allowed.method === request.method && allowed.path.test(route)))
        {
            return Response.json({ error: "모델의 길이 아니에요." }, { status: 404 });
        }

        return forward(`${turn.model.url}/${rest.map(encodeURIComponent).join("/")}${search(request)}`, request, turn.model.headers, send);
    }

    const app = kind === "apps" && rest.length === 1 ? turn.apps.get(rest[0] ?? "") : undefined;

    if (app !== undefined)
    {
        // ⚠ 앱 서버의 주소는 설치한 그대로 보낸다. 실행기가 붙인 쿼리는 버린다(MCP 의 길은 쿼리를 쓰지 않는다)
        return forward(app.url, request, app.headers, send);
    }

    return Response.json({ error: "이 차례에 없는 대리 길이에요." }, { status: 404 });
};
