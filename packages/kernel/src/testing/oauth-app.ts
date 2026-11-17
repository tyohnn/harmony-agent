import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";

import { mixedHandler } from "./mixed-tools";
import { agentDesk, type AgentClient, type AgentDeskOptions } from "./oauth-agents";

/**
 * OAuth 로 지켜지는 시험 앱 서버(7b-2). 같은 HTTP 서버가 MCP 서버 · 보호 자원 메타데이터 · 작은 인가 서버를 함께 맡는다. 커널 테스트만 쓴다.
 *
 * | 위치 | 무엇 |
 * |---|---|
 * | `POST /mcp` | MCP 서버. `era` 가 `legacy` 면 2025-11-25 만 아는 SDK 1.x 서버, `modern` 이면 2026-07-28 과 옛 시대를 함께 받는 SDK 2.x 서버 |
 * | `GET /.well-known/oauth-protected-resource/mcp` | 보호 자원 메타데이터 |
 * | `GET /.well-known/oauth-authorization-server/as` | 인가 서버 메타데이터(issuer 에 경로 `/as` 가 있다) |
 * | `GET /as/authorize` | 사람이 동의했다고 보고 바로 콜백으로 넘긴다 |
 * | `POST /as/token` · `/as/register` · `/as/revoke` | 토큰(인가 코드 · 갱신 · 에이전트의 `client_credentials`) · 동적 등록(소유자의 토큰을 실으면 에이전트 등록) · 철회 |
 * | `DELETE /as/register/<번호>` | 에이전트 등록 삭제하기(RFC 7592, `oauth-agents.ts`) |
 *
 * ⚠ 도구 `add_card` 는 `cards.write` 가 있어야 한다. 없으면 403 `insufficient_scope` 로 답한다.
 * ⚠ `mixed` 면 전송이 토큰 없이도 열리고 도구마다 `securitySchemes` 를 적는다(`mixed-tools.ts`). 담긴 토큰이 틀리면 그때만 401 이다.
 */
export interface OAuthAppOptions
{
    era: "legacy" | "modern";
    tokenTtlSec: number;
    /** 청한 범위 대신 이 범위만 준다(단계 올리기를 확인하려고) */
    grantScope?: string;
    iss: "include" | "omit" | "wrong";
    issSupported: boolean;
    cimd: boolean;
    registration: boolean;
    revocation: boolean;
    /** 갱신할 때마다 새 갱신 토큰을 준다 */
    rotate: boolean;
    /** 전송은 열고 도구마다 인증을 적는 섞인 인증(ChatGPT 의 `securitySchemes`) */
    mixed?: boolean;
    /** 미리 등록해 둔 클라이언트(번호와 콜백) */
    preRegistered?: { readonly clientId: string; readonly redirectUris: ReadonlyArray<string> };
    /** OpenID Connect 를 받는다. `openid` 를 알리고, 청하면 ID 토큰(서명 없음)에 지금 로그인한 사람(`signIn`)의 `sub` 를 담는다 */
    openid: boolean;
    /** 에이전트의 계정을 받는다(2026-11-06). 이 범위를 담은 소유자의 토큰으로 등록하고, 에이전트는 등록한 공개 키로 서명한 증서로 토큰을 받는다 */
    agents?: AgentDeskOptions;
    /** `list_cards` 가 돌려줄 카드와 그 카드를 볼 수 있는 사용자. 토큰의 사용자(사람이면 동의한 사람, 에이전트면 그 클라이언트 번호)가 볼 수 있는 카드만 받는다 */
    cards?: ReadonlyArray<{ readonly title: string; readonly owners: ReadonlyArray<string> }>;
}

export interface OAuthAppRecords
{
    readonly authorize: Array<URLSearchParams>;
    readonly token: Array<URLSearchParams>;
    readonly register: Array<unknown>;
    readonly revoke: Array<URLSearchParams>;
    /** MCP 요청마다 담겨 온 `Authorization` 과 `MCP-Protocol-Version` */
    readonly mcp: Array<{ readonly authorization?: string; readonly version?: string; readonly method?: string }>;
    readonly calls: Array<string>;
    /** 에이전트의 증서로 받은 칸 */
    readonly assertions: Array<Readonly<Record<string, unknown>>>;
    /** 에이전트 등록에 담겨 온 본문과 `Authorization` */
    readonly agentRegistrations: Array<{ readonly body: unknown; readonly authorization?: string }>;
    /** 섞인 인증 모드에서 서버에 닿은 도구와 받은 `_meta` */
    readonly mixedCalls: Array<{ readonly name: string; readonly meta: unknown }>;
}

export interface OAuthApp
{
    readonly base: string;
    readonly url: string;
    readonly issuer: string;
    readonly options: OAuthAppOptions;
    readonly records: OAuthAppRecords;
    /** 내준 토큰을 모두 철회한다 */
    readonly revokeAll: () => void;
    /** 내준 접근 토큰을 모두 끝낸다(갱신 토큰은 둔다) */
    readonly expireAll: () => void;
    /** 다음 동의 화면에 로그인한 사람. ID 토큰의 `sub` 가 된다 */
    readonly signIn: (subject: string) => void;
    /** 접근 토큰마다 동의한 사람 */
    readonly subjectOf: (accessToken: string) => string | undefined;
    /** 등록된 에이전트 */
    readonly agentClients: () => ReadonlyArray<AgentClient>;
    /** 앱의 관리자가 그 카드를 그 사용자(에이전트면 클라이언트 번호)에게 배정한다 */
    readonly assign: (title: string, subject: string) => void;
    readonly close: () => Promise<void>;
}

interface Grant
{
    readonly clientId: string;
    readonly scope: string;
    readonly resource: string;
    readonly subject: string;
}

const textOf = async (request: IncomingMessage): Promise<string> =>
{
    const chunks: Array<Buffer> = [];

    for await (const chunk of request)
    {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }

    return Buffer.concat(chunks).toString("utf8");
};

const json = (response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void =>
{
    response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const TOOLS = [
    { name: "list_cards", description: "카드 보기", inputSchema: { type: "object" as const }, annotations: { readOnlyHint: true }, _meta: { ui: { visibility: ["model", "app"] } } },
    { name: "add_card", description: "카드 만들기", inputSchema: { type: "object" as const }, _meta: { ui: { visibility: ["model", "app"] } } },
];

export const startOAuthApp = async (overrides: Partial<OAuthAppOptions> = {}): Promise<OAuthApp> =>
{
    const options: OAuthAppOptions = { era: "legacy", tokenTtlSec: 3600, iss: "include", issSupported: true, cimd: false, registration: true, revocation: true, rotate: true, openid: false, ...overrides };
    const desk = agentDesk(options.agents ?? { scope: "agents.write", jwks: () => undefined });
    const records: OAuthAppRecords = { authorize: [], token: [], register: [], revoke: [], mcp: [], calls: [], assertions: desk.assertions, agentRegistrations: [], mixedCalls: [] };
    const owners = new Map((options.cards ?? []).map((card) => [card.title, [...card.owners]]));
    const clients = new Map<string, { readonly redirectUris: ReadonlyArray<string> }>(options.preRegistered === undefined ? [] : [[options.preRegistered.clientId, { redirectUris: options.preRegistered.redirectUris }]]);
    const codes = new Map<string, Grant & { readonly redirectUri: string; readonly challenge: string }>();
    const access = new Map<string, Grant & { readonly expiresAt: number }>();
    const refresh = new Map<string, Grant>();
    let base = "";
    let signedIn = "user-1";

    const idToken = (grant: Grant): string =>
        ["eyJhbGciOiJub25lIn0", Buffer.from(JSON.stringify({ iss: `${base}/as`, sub: grant.subject, aud: grant.clientId, exp: Math.floor(Date.now() / 1000) + 300 })).toString("base64url"), ""].join(".");

    const issue = (grant: Grant): Record<string, unknown> =>
    {
        const accessToken = `at_${randomBytes(12).toString("hex")}`;
        const refreshToken = `rt_${randomBytes(12).toString("hex")}`;

        access.set(accessToken, { ...grant, expiresAt: Date.now() + options.tokenTtlSec * 1000 });
        refresh.set(refreshToken, grant);

        const openid = options.openid && grant.scope.split(" ").includes("openid") ? { id_token: idToken(grant) } : {};

        return { access_token: accessToken, token_type: "Bearer", expires_in: options.tokenTtlSec, refresh_token: refreshToken, scope: grant.scope, ...openid };
    };

    const tool = async (name: string, grant?: Grant): Promise<{ content: Array<{ type: "text"; text: string }> }> =>
    {
        records.calls.push(name);

        if (name === "list_cards" && options.cards !== undefined && grant !== undefined)
        {
            return { content: [{ type: "text", text: JSON.stringify(options.cards.filter((card) => (owners.get(card.title) ?? []).includes(grant.subject)).map((card) => card.title)) }] };
        }

        return { content: [{ type: "text", text: `${name} 했어요` }] };
    };

    const legacyServer = (grant?: Grant): Server =>
    {
        const server = new Server({ name: "oauth-legacy", version: "0" }, { capabilities: { tools: {}, resources: {} } });

        server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
        server.setRequestHandler(CallToolRequestSchema, async (request) => tool(request.params.name, grant));

        return server;
    };

    const modern = createMcpHandler(() =>
    {
        const server = new McpServer({ name: "oauth-modern", version: "0" }, { capabilities: { tools: {} } });

        for (const definition of TOOLS)
        {
            server.registerTool(definition.name, { description: definition.description, _meta: definition._meta, ...(definition.annotations === undefined ? {} : { annotations: definition.annotations }) }, async () => tool(definition.name));
        }

        return server;
    });

    const mixed = mixedHandler(() => base, access, records.mixedCalls);

    const challenge = (extra = ""): string => `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp", scope="cards.read cards.write"${extra}`;

    const mcp = async (request: IncomingMessage, response: ServerResponse): Promise<void> =>
    {
        const text = await textOf(request);
        const body: unknown = text === "" ? undefined : JSON.parse(text);
        const authorization = request.headers.authorization;
        const header = request.headers["mcp-protocol-version"];

        records.mcp.push({ ...(authorization === undefined ? {} : { authorization }), ...(typeof header === "string" ? { version: header } : {}), ...(isRecord(body) && typeof body.method === "string" ? { method: body.method } : {}) });

        const token = authorization?.startsWith("Bearer ") === true ? access.get(authorization.slice(7)) : undefined;

        if ((token === undefined || token.expiresAt <= Date.now() || token.resource !== `${base}/mcp`) && !(options.mixed === true && authorization === undefined))
        {
            json(response, 401, { error: "invalid_token" }, { "www-authenticate": challenge() });

            return;
        }

        if (token !== undefined && options.mixed !== true && isRecord(body) && body.method === "tools/call" && isRecord(body.params) && body.params.name === "add_card" && !token.scope.split(" ").includes("cards.write"))
        {
            json(response, 403, { error: "insufficient_scope" }, { "www-authenticate": `Bearer error="insufficient_scope", scope="cards.write", resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` });

            return;
        }

        if (options.era === "modern" || options.mixed === true)
        {
            const headers = new Headers();

            for (const [name, value] of Object.entries(request.headers))
            {
                if (typeof value === "string")
                {
                    headers.set(name, value);
                }
            }

            const answer = await (options.mixed === true ? mixed : modern).fetch(new Request(`${base}${request.url ?? "/mcp"}`, { method: request.method ?? "POST", headers, ...(request.method === "POST" ? { body: text } : {}) }));

            response.writeHead(answer.status, Object.fromEntries(answer.headers.entries())).end(await answer.text());

            return;
        }

        const server = legacyServer(token);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });

        response.on("close", () =>
        {
            void transport.close();
            void server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(request, response, body);
    };

    const authorize = (url: URL, response: ServerResponse): void =>
    {
        const query = url.searchParams;
        const clientId = query.get("client_id") ?? "";
        const redirectUri = query.get("redirect_uri") ?? "";
        const known = clients.get(clientId);

        records.authorize.push(query);

        if ((known === undefined && !(options.cimd && clientId.startsWith("https://"))) || (known !== undefined && !known.redirectUris.includes(redirectUri)) || query.get("code_challenge_method") !== "S256")
        {
            json(response, 400, { error: "invalid_request" });

            return;
        }

        const code = `code_${randomBytes(12).toString("hex")}`;
        const target = new URL(redirectUri);

        codes.set(code, { clientId, redirectUri, challenge: query.get("code_challenge") ?? "", resource: query.get("resource") ?? "", scope: options.grantScope ?? query.get("scope") ?? "", subject: signedIn });
        target.searchParams.set("code", code);
        target.searchParams.set("state", query.get("state") ?? "");

        if (options.iss !== "omit")
        {
            target.searchParams.set("iss", options.iss === "wrong" ? "https://attacker.example" : `${base}/as`);
        }

        response.writeHead(302, { location: target.toString() }).end();
    };

    const tokenEndpoint = (form: URLSearchParams, response: ServerResponse): void =>
    {
        records.token.push(form);

        if (form.get("grant_type") === "authorization_code")
        {
            const grant = codes.get(form.get("code") ?? "");
            const verifier = form.get("code_verifier") ?? "";

            codes.delete(form.get("code") ?? "");

            if (grant === undefined || grant.clientId !== form.get("client_id") || grant.redirectUri !== form.get("redirect_uri") || grant.resource !== form.get("resource") || createHash("sha256").update(verifier).digest("base64url") !== grant.challenge)
            {
                json(response, 400, { error: "invalid_grant" });

                return;
            }

            json(response, 200, issue(grant));

            return;
        }

        if (form.get("grant_type") === "client_credentials" && options.agents !== undefined)
        {
            const client = desk.authenticate(form, `${base}/as`);

            if (client === undefined || form.get("resource") !== `${base}/mcp`)
            {
                json(response, 400, { error: "invalid_client" });

                return;
            }

            const { refresh_token: _none, ...issued } = issue({ clientId: client.clientId, scope: "cards.read cards.write", resource: `${base}/mcp`, subject: client.clientId });

            json(response, 200, issued);

            return;
        }

        if (form.get("grant_type") === "refresh_token")
        {
            const presented = form.get("refresh_token") ?? "";
            const grant = refresh.get(presented);

            if (grant === undefined || grant.clientId !== form.get("client_id") || grant.resource !== form.get("resource"))
            {
                json(response, 400, { error: "invalid_grant" });

                return;
            }

            const issued = issue(grant);

            if (options.rotate)
            {
                refresh.delete(presented);
                json(response, 200, issued);

                return;
            }

            refresh.delete(String(issued.refresh_token));

            const { refresh_token: _rotated, ...kept } = issued;

            json(response, 200, kept);

            return;
        }

        json(response, 400, { error: "unsupported_grant_type" });
    };

    const server = createServer((request, response) =>
    {
        const url = new URL(request.url ?? "/", "http://localhost");
        const work = async (): Promise<void> =>
        {
            switch (url.pathname)
            {
                case "/mcp":
                    await mcp(request, response);

                    return;
                case "/.well-known/oauth-protected-resource/mcp":
                    json(response, 200, { resource: `${base}/mcp`, authorization_servers: [`${base}/as`], scopes_supported: ["cards.read", "cards.write"] });

                    return;
                case "/.well-known/oauth-authorization-server/as":
                    json(response, 200, {
                        issuer: `${base}/as`,
                        authorization_endpoint: `${base}/as/authorize`,
                        token_endpoint: `${base}/as/token`,
                        ...(options.registration ? { registration_endpoint: `${base}/as/register` } : {}),
                        ...(options.revocation ? { revocation_endpoint: `${base}/as/revoke` } : {}),
                        scopes_supported: ["cards.read", "cards.write", "offline_access", ...(options.openid ? ["openid"] : []), ...(options.agents === undefined ? [] : [options.agents.scope])],
                        code_challenge_methods_supported: ["S256"],
                        token_endpoint_auth_methods_supported: options.agents === undefined ? ["none"] : ["none", "private_key_jwt"],
                        client_id_metadata_document_supported: options.cimd,
                        authorization_response_iss_parameter_supported: options.issSupported,
                    });

                    return;
                case "/as/authorize":
                    authorize(url, response);

                    return;
                case "/as/token":
                    tokenEndpoint(new URLSearchParams(await textOf(request)), response);

                    return;
                case "/as/register":
                {
                    const body: unknown = JSON.parse(await textOf(request));
                    const clientId = `client_${randomBytes(6).toString("hex")}`;

                    if (request.headers.authorization !== undefined && options.agents !== undefined)
                    {
                        const owner = access.get(request.headers.authorization.replace(/^Bearer /, ""));
                        const answer = desk.register(owner === undefined || owner.expiresAt <= Date.now() ? undefined : owner, body, base);

                        records.agentRegistrations.push({ body, authorization: request.headers.authorization });
                        json(response, answer.status, answer.body);

                        return;
                    }

                    records.register.push(body);
                    clients.set(clientId, { redirectUris: isRecord(body) && Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [] });
                    json(response, 201, { client_id: clientId, token_endpoint_auth_method: "none" });

                    return;
                }
                case "/as/revoke":
                {
                    const form = new URLSearchParams(await textOf(request));

                    records.revoke.push(form);
                    refresh.delete(form.get("token") ?? "");
                    access.delete(form.get("token") ?? "");
                    response.writeHead(200).end();

                    return;
                }
                default:
                    if (url.pathname.startsWith("/as/register/") && request.method === "DELETE")
                    {
                        response.writeHead(desk.remove(url.pathname.slice("/as/register/".length), request.headers.authorization)).end();

                        return;
                    }

                    json(response, 404, { error: "없어요" });
            }
        };

        void work().catch((error: unknown) => response.writeHead(500).end(String(error)));
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    return {
        base,
        url: `${base}/mcp`,
        issuer: `${base}/as`,
        options,
        records,
        revokeAll: () =>
        {
            access.clear();
            refresh.clear();
        },
        signIn: (subject) =>
        {
            signedIn = subject;
        },
        subjectOf: (accessToken) => access.get(accessToken)?.subject,
        agentClients: () => [...desk.clients.values()],
        assign: (title, subject) => owners.get(title)?.push(subject),
        expireAll: () =>
        {
            for (const [token, grant] of access)
            {
                access.set(token, { ...grant, expiresAt: 0 });
            }
        },
        close: async () =>
        {
            await modern.close();
            await mixed.close();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        },
    };
};
