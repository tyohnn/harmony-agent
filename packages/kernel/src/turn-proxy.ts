import { randomUUID } from "node:crypto";

import type { McpHttpServerConfig } from "@anthropic-ai/claude-agent-sdk";

import { kernelEnv, type KernelConfig, type KernelEnv } from "./config";
import { guardedFetch, type FetchLike } from "./egress";
import { tapedSend } from "./model-tape";
import { claimsOf, publicUrl, signedToken } from "./grants";
import { seal, unseal, vaultKey } from "./vault";

/**
 * 실행기 밖의 대리 창구(실행 구조 C-5). 실행기 안의 모델이 셸로 환경을 읽고 프로세스 목록을 볼 수 있으므로, 실행기에는 비밀을 두지 않는다.
 * 대신 턴마다 **짧게 사는 키 하나**를 주고, 비밀이 드는 요청은 서버가 키를 알아본 뒤 비밀을 붙여 대신 보낸다.
 *
 * ⚠ **대신 보내는 길은 둘이다.** 모델 호출(`/proxy/model/…`)은 Anthropic(또는 AI Gateway)으로, 앱 · 에이전트 정의의 MCP 서버(`/proxy/apps/<이름>`)는 그 서버로
 *    간다. 앞은 Console 키를, 뒤는 앱 API 의 키(`grants.ts`)와 금고의 OAuth 토큰을 서버가 붙인다. 이 비밀들은 턴 명세에도, 실행기의 환경에도,
 *    `--mcp-config` 인자에도 실리지 않는다.
 * ⚠ **키는 그 세션의 그 턴에만 듣는다.** 서명한 본문(`k: "proxy"`)에 세션 · 조직 · 턴을 싣고, 창구의 세션과 다르거나 턴이 끝나 DB 에서 삭제됐으면
 *    거절한다. 서명의 만료(`LIFETIME_MS`)는 턴을 삭제하지 못했을 때 키가 듣는 시간을 줄인다. 앱의 키와 종류 칸이 달라 서로의 창구에서 듣지 않는다.
 * ⚠ **앱 서버의 대리는 판정을 더하지 않는다.** 앱 도구는 앱 서버가 실행하고 권한은 훅과 승인이 지키므로, 키를 가진 모델이 이 창구로 앱 서버를 직접 호출해도
 *    예전에 머리의 키를 읽어 호출하던 것보다 더 얻는 것이 없다. 달라지는 것은 비밀이 실행기에 없다는 것(턴이 끝나면 키가 죽는다는 것)이다.
 * ⚠ **턴은 DB 의 표(`ProxyTurnStore`)에 적고, 위 서버와 그 비밀은 금고의 키로 봉인해 적는다**(2026-11-07). 창구는 어느 인스턴스가 요청을 받아도
 *    DB 에서 턴을 읽어 풀고 보낸다. 봉인은 그 조직 · 세션 · 턴에 묶여(`sealContext`) 다른 턴의 줄로 옮겨 적어도 풀리지 않는다. 금고의 키가 없으면
 *    턴을 열지 않고 던진다. 비밀을 봉인하지 않고 DB 에 적지 않기 위해서다.
 * ⚠ `KERNEL_TURN_PROXY=off` 면 열지 않는다(옛 길: 모델의 키를 실행기의 환경으로, 앱의 키를 MCP 머리로 준다). 창구에 닿지 못하는 곳에서 쓴다.
 */
const LIFETIME_MS = 6 * 60 * 60 * 1000;

const PROXY_KIND = "proxy";

/** 그 턴의 대리 키를 실을 실행기의 환경 이름. MCP 머리에는 `${…}` 자리만 적고 클로드 코드가 채운다 */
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

/** 봉인의 문맥. 그 조직 · 세션 · 턴에 묶는다 */
const sealContext = (tenantId: string, sessionId: string, turnId: string): string => `turn-proxy:${tenantId}:${sessionId}:${turnId}`;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const isUpstream = (value: unknown): value is Upstream =>
    isRecord(value) && typeof value.url === "string" && isRecord(value.headers) && Object.values(value.headers).every((header) => typeof header === "string");

/** 봉인을 푼 글을 위 서버들로 읽는다. 모양이 맞지 않으면 `undefined` 다 */
const upstreamsOf = (text: string): { readonly model: Upstream | undefined; readonly apps: ReadonlyArray<readonly [string, Upstream]> } | undefined =>
{
    const parsed: unknown = JSON.parse(text);

    if (!isRecord(parsed) || !Array.isArray(parsed.apps) || (parsed.model !== undefined && !isUpstream(parsed.model)))
    {
        return undefined;
    }

    const apps = parsed.apps.flatMap((entry: unknown): Array<readonly [string, Upstream]> => (Array.isArray(entry) && typeof entry[0] === "string" && isUpstream(entry[1]) ? [[entry[0], entry[1]]] : []));

    return apps.length === parsed.apps.length ? { model: isUpstream(parsed.model) ? parsed.model : undefined, apps } : undefined;
};

/** 창구의 주소. 창의 라우트 `apps/shell/src/app/api/sessions/[id]/proxy/[...path]/route.ts` 와 같아야 한다 */
export const proxyUrl = (sessionId: string, env: NodeJS.ProcessEnv = process.env): string => `${publicUrl(env)}/api/sessions/${encodeURIComponent(sessionId)}/proxy`;

/** 서버가 가진 모델의 길(`config.sdkEnv`)에서 모델 호출이 향할 곳. 키가 없으면 `undefined` 다 */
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

/** 대리 없이 모델의 키를 실행기의 환경으로 줄 때의 이름들(`KERNEL_TURN_PROXY=off` 와 대리를 열지 않는 테스트) */
export const directModelEnv = (sdkEnv: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> =>
    Object.fromEntries(["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"].map((name): [string, string | undefined] => [name, sdkEnv[name]]).filter(([, value]) => value !== undefined));

/** 실행기가 받을 모델의 길. 대리가 있으면 짧은 대리 키와 창구의 주소이고, 없으면 모델의 키 그대로다 */
export const modelEnvOf = (sdkEnv: Readonly<Record<string, string | undefined>>, proxy: OpenedProxy | undefined): Readonly<Record<string, string | undefined>> =>
    proxy === undefined ? directModelEnv(sdkEnv) : proxy.env;

/** 대리 창구 뒤로 옮긴 서버를 창구의 것으로 바꾼다. 시스템 도구의 `os` 서버는 여기 없다(실행기의 연결로 잇는다, `system-tools/link.ts`) */
export const behindProxy = (servers: Readonly<Record<string, McpHttpServerConfig>>, proxy: OpenedProxy | undefined): Record<string, McpHttpServerConfig> =>
    Object.fromEntries(Object.entries(servers).map(([name, server]) => [name, proxy?.servers[name] ?? server]));

export interface OpenedProxy
{
    /** 실행기의 환경에 더할 것. 모델의 길(`ANTHROPIC_*`)과 MCP 머리의 자리(`PROXY_TOKEN_ENV`)다. 짧은 키는 여기에만 있다 */
    readonly env: Readonly<Record<string, string>>;
    /** 명세에 실을 MCP 서버. 머리가 있던 서버는 대리 창구를 가리키고 머리에는 키 자리만 적는다. 머리가 없던 서버는 그대로다 */
    readonly servers: Readonly<Record<string, McpHttpServerConfig>>;
    /** 턴을 DB 에서 삭제한다. 그 뒤로 이 턴의 키는 듣지 않는다 */
    readonly release: () => Promise<void>;
}

export interface ProxyTurn
{
    readonly sessionId: string;
    /** 서버가 가진 모델의 길(`config.sdkEnv`) */
    readonly sdkEnv: Readonly<Record<string, string | undefined>>;
    /** 에이전트 정의 · 설치한 앱의 MCP 서버(`os` 서버는 넣지 않는다. 실행기의 연결로 잇는다) */
    readonly servers: Readonly<Record<string, McpHttpServerConfig>>;
}

const isHttp = (server: McpHttpServerConfig): server is McpHttpServerConfig & { readonly headers: Readonly<Record<string, string>> } =>
    server.headers !== undefined && Object.keys(server.headers).length > 0;

/**
 * 턴 하나의 대리를 열고 실행기에 줄 것을 낸다. 머리가 있던 MCP 서버(앱 API 의 키 · OAuth 토큰이 든 서버)만 창구 뒤로 옮긴다.
 *
 * ⚠ 이름이 길 조각이 되므로 퍼센트 인코딩한다. 같은 이름의 서버는 하나뿐이다(`toolOptions` 가 합친다).
 * ⚠ 그 조직의 세션이 아니라 DB 에 적지 못하거나 금고의 키가 없으면 던진다.
 */
export const openProxy = async (turn: ProxyTurn, config: Pick<KernelConfig, "store" | "tenantId" | "root">, now: Date = new Date(), env: NodeJS.ProcessEnv = process.env): Promise<OpenedProxy> =>
{
    const { store, tenantId } = config;
    const vault = vaultKey(config.root, env);

    if (!vault.ok)
    {
        throw new Error(`금고의 키가 없어 대리 창구를 열지 못했어요(${vault.reason}). KERNEL_VAULT_KEY 를 넣어 주세요.`);
    }

    const turnId = randomUUID();
    const expiresAt = now.getTime() + LIFETIME_MS;
    const token = signedToken({ k: PROXY_KIND, s: turn.sessionId, t: tenantId, u: turnId, e: expiresAt });
    const model = modelUpstream(turn.sdkEnv);
    const behind = Object.entries(turn.servers).filter(([, server]) => isHttp(server));
    const apps = behind.map(([name, server]): [string, Upstream] => [name, { url: server.url, headers: server.headers ?? {} }]);
    const root = proxyUrl(turn.sessionId, env);
    const sealed = seal(vault.key, JSON.stringify({ ...(model === undefined ? {} : { model }), apps }), sealContext(tenantId, turn.sessionId, turnId));

    if (!(await store.openProxyTurn(tenantId, { turnId, sessionId: turn.sessionId, sealed, expiresAt: new Date(expiresAt).toISOString() })))
    {
        throw new Error(`대리 창구의 턴을 DB 에 적지 못했어요(${turn.sessionId}).`);
    }

    return {
        env: {
            [PROXY_TOKEN_ENV]: token,
            ...(model === undefined ? {} : { ANTHROPIC_BASE_URL: `${root}/model`, ANTHROPIC_AUTH_TOKEN: token, ANTHROPIC_API_KEY: "" }),
        },
        servers: Object.fromEntries(behind.map(([name, server]): [string, McpHttpServerConfig] =>
            [name, { ...server, url: `${root}/apps/${encodeURIComponent(name)}`, headers: { authorization: `Bearer \${${PROXY_TOKEN_ENV}}` } }])),
        release: () => store.closeProxyTurn(tenantId, turnId),
    };
};

/**
 * 턴 하나의 대리. `KERNEL_TURN_PROXY=off` 면 열지 않고 `undefined` 다. 열지 못해 던질 때는 먼저 `cleanup`(앞서 연 `os` 창구의 턴을 삭제하기)을
 * 호출하고 던진다. 턴이 실행되지 않았는데 DB 에 턴이 남지 않게 하기 위해서다.
 */
export const proxyForTurn = async (turn: ProxyTurn, config: Pick<KernelConfig, "store" | "tenantId" | "root">, cleanup: () => Promise<void> | undefined): Promise<OpenedProxy | undefined> =>
{
    if (process.env.KERNEL_TURN_PROXY === "off")
    {
        return undefined;
    }

    try
    {
        return await openProxy(turn, config);
    }
    catch (error)
    {
        // ⚠ 치우다 실패해도 열지 못한 이유를 가리지 않게 그 실패는 기록만 한다
        await Promise.resolve(cleanup()).catch((cleanupError: unknown) => console.error("[kernel] 대리를 열지 못해 앞서 연 턴을 치우다 실패했어요", cleanupError));
        throw error;
    }
};

/** 창구가 쓰는 DB · 시각 · 금고의 환경 · 위로 보내는 길. 창의 라우트는 넘기지 않고 테스트가 넘긴다 */
export interface ProxyDesk
{
    readonly env?: KernelEnv;
    readonly now?: Date;
    readonly processEnv?: NodeJS.ProcessEnv;
    readonly send?: FetchLike;
}

/**
 * 창구에 들어온 키가 가리키는 실행되는 턴. 서명이 틀리거나 끝났거나 다른 세션의 키거나 DB 에 없는 턴이거나 봉인이 풀리지 않으면 `undefined` 다.
 */
export const proxyTurnOf = async (sessionId: string, authorization: string | null, desk: ProxyDesk = {}): Promise<LiveProxy | undefined> =>
{
    const env = desk.env ?? kernelEnv();
    const now = desk.now ?? new Date();
    const token = /^Bearer\s+(.+)$/i.exec(authorization ?? "")?.[1];
    const claims = token === undefined ? undefined : claimsOf(token, now);

    if (claims === undefined || claims.k !== PROXY_KIND || claims.s !== sessionId || typeof claims.u !== "string" || typeof claims.t !== "string")
    {
        return undefined;
    }

    const record = await env.store.getProxyTurn(claims.t, sessionId, claims.u, now);
    const vault = record === undefined ? undefined : vaultKey(env.root, desk.processEnv ?? process.env);
    const opened = record === undefined || vault === undefined || !vault.ok ? undefined : unseal([vault.key, ...vault.previous], record.sealed, sealContext(claims.t, sessionId, claims.u));
    const upstreams = opened === undefined ? undefined : upstreamsOf(opened);

    return upstreams === undefined ? undefined : { turnId: claims.u, sessionId, tenantId: claims.t, model: upstreams.model, apps: new Map(upstreams.apps) };
};

/**
 * 위로 보내는 요청 머리의 허용 목록. 실행기가 보낸 인증 머리 · 쿠키 · 서버의 망이 붙인 머리(`x-forwarded-*` · `x-vercel-*` 등)는 보내지 않고 비밀은 서버가 붙인다.
 * 모델 길(Anthropic 의 SDK 가 싣는 `anthropic-*` · `x-app` · `x-stainless-*`)과 MCP 길(`mcp-*` · `last-event-id`)이 쓰는 것만 둔다.
 */
const FORWARDED = /^(accept|content-type|user-agent|last-event-id|idempotency-key|mcp-.+|anthropic-.+|x-app|x-stainless-.+)$/i;

/** 돌려보내지 않는 답의 머리. `fetch` 가 몸을 이미 풀어서 길이와 인코딩이 맞지 않는다 */
const ANSWER_WITHHELD = /^(content-encoding|content-length|transfer-encoding|connection|keep-alive|set-cookie)$/i;

/** 모델 길에서 닿는 끝점. 같은 키가 닿는 다른 끝점(파일 · 일괄 처리 등)은 열지 않는다 */
const MODEL_ROUTES: ReadonlyArray<{ readonly method: string; readonly path: RegExp }> = [
    { method: "POST", path: /^v1\/messages(\/count_tokens)?$/ },
    { method: "GET", path: /^v1\/models(\/[^/]+)?$/ },
];

const UNAUTHORIZED = { error: "이 세션의 대리 키가 아니에요. 턴이 끝났거나 다른 세션의 키예요." };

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
        //    넘겨주기로 서버 안쪽을 호출하게 해 그 답을 실행기의 모델에게 돌려주는 길을 닫는다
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
 * 키가 그 세션의 실행되는 턴을 가리키지 않으면 위로 아무것도 보내지 않고 401 이다.
 */
export const answerProxy = async (sessionId: string, path: ReadonlyArray<string>, request: Request, desk: ProxyDesk = {}): Promise<Response> =>
{
    const turn = await proxyTurnOf(sessionId, request.headers.get("authorization"), desk);
    const send = desk.send ?? guardedFetch;

    if (turn === undefined)
    {
        return Response.json(UNAUTHORIZED, { status: 401 });
    }

    const [kind, ...rest] = path;

    if (kind === "model" && turn.model !== undefined)
    {
        // ⚠ 모델에게 보내는 길은 허용한 끝점뿐이다(`MODEL_ROUTES`). `..` 같은 조각으로 위 서버의 다른 자리를 호출하지 못하게 한다
        const route = rest.join("/");

        if (rest.some((part) => part === ".." || part === "." || part === "") || !MODEL_ROUTES.some((allowed) => allowed.method === request.method && allowed.path.test(route)))
        {
            return Response.json({ error: "모델의 길이 아니에요." }, { status: 404 });
        }

        const answer = await forward(`${turn.model.url}/${rest.map(encodeURIComponent).join("/")}${search(request)}`, request, turn.model.headers, tapedSend(send, route, sessionId));

        // ⚠ 거절된 키는 클로드 코드가 몇 분 되풀이한 뒤 「Not logged in · Please run /login」 한 줄로만 끝낸다(2026-11-23, `docs/findings.md`).
        //    그 글로는 서버의 키가 거절됐다는 것을 알 수 없어 서버 기록에 남긴다. 키의 값은 싣지 않는다
        // ⚠ 403 은 키가 아니라 그 모델을 쓸 권한이 없을 때도 온다(permission_error). 그래서 401 만 키의 거절로 단정한다(규약 리뷰).
        //    되풀이마다 한 줄씩 남는다. 턴은 요청마다 DB 에서 읽어 「이미 남겼다」를 두려면 DB 쓰기가 하나 더 들어서 그대로 둔다
        if (answer.status === 401 || answer.status === 403)
        {
            const what = answer.status === 401 ? "모델이 서버의 키를 거절했어요" : "모델이 서버의 요청을 거절했어요(키나 그 모델을 쓸 권한)";

            console.error(`[kernel] ${what}(${answer.status}, ${new URL(turn.model.url).host}, 세션 ${sessionId}). 클로드 코드는 이 답을 되풀이하다 「Not logged in · Please run /login」으로 턴을 끝냅니다. 서버의 키(CLAUDE_API_KEY · ANTHROPIC_API_KEY · AI_GATEWAY_API_KEY)와 모델 권한을 확인합니다`);
        }

        return answer;
    }

    const app = kind === "apps" && rest.length === 1 ? turn.apps.get(rest[0] ?? "") : undefined;

    if (app !== undefined)
    {
        // ⚠ 앱 서버의 주소는 설치한 그대로 보낸다. 실행기가 붙인 쿼리는 버린다(MCP 의 길은 쿼리를 쓰지 않는다)
        return forward(app.url, request, app.headers, send);
    }

    return Response.json({ error: "이 턴에 없는 대리 길이에요." }, { status: 404 });
};
