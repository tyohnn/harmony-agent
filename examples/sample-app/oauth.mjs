// 본보기 앱의 OAuth 보호 모드(7b-2). 같은 MCP 서버를 `/secure/mcp` 에 한 세트 더 세우고, 그 경로는 Bearer 토큰이 있어야 연다. 토큰은 같은
// 프로세스 안의 작은 인가 서버(`/oauth/*`)가 준다. e2e 가 인터넷 없이 「연결하기」의 흐름을 끝까지 실행하려고 둔 **시험용**이다.
//
// | 경로 | 무엇 |
// |---|---|
// | `GET /.well-known/oauth-protected-resource/secure/mcp` | 보호 자원 메타데이터(RFC 9728). 인가 서버는 `/oauth` 하나다 |
// | `GET /.well-known/oauth-authorization-server/oauth` | 인가 서버 메타데이터(RFC 8414). issuer 에 경로가 있어 경로를 끼운 주소에 선다 |
// | `GET` · `POST /oauth/authorize` | 동의 화면과 그 답. 허용하면 code · state · iss 를 담아 콜백으로 넘긴다(RFC 9207). 「보기만 허락」은 `cards.write` 를 뺀 범위를 준다 |
// | `POST /oauth/token` | 인가 코드(PKCE S256 · redirect_uri · resource 를 비교한다)와 갱신(갱신 토큰을 돌려 새로 준다), 에이전트의 `client_credentials`(`agents.mjs`) |
// | `POST /oauth/register` | 동적 등록(RFC 7591). 공개 클라이언트만 받는다. 소유자의 토큰을 실으면 에이전트 등록이다(`agents.mjs`) |
// | `DELETE /oauth/register/<번호>` · `GET` · `POST /secure/agents` | 에이전트 등록 삭제하기(RFC 7592)와 에이전트의 권한 화면(`agents.mjs`) |
// | `POST /oauth/revoke` | 철회(RFC 7009) |
// | `POST /oauth/test/expire` · `POST /oauth/test/revoke` · `GET /oauth/test/stats` | 시험용 엔드포인트: 접근 토큰을 끝내기, 모두 철회하기, 토큰으로 호출한 도구의 수 |
//
// ⚠ 범위는 `cards.read`(보기 · 화면 · 대화 읽기)와 `cards.write`(만들기 · 끝내기)다. 401 의 도전이 둘 다 청하고, 쓰는 도구를 `cards.read`
//    만 가진 토큰으로 호출하면 403 `insufficient_scope` 로 답한다.
// ⚠ 토큰과 코드와 클라이언트는 이 프로세스의 메모리에만 있다. 서버가 다시 실행되면 모두 사라져 셸은 「다시 연결」을 보게 된다.
// ⚠ **에이전트의 계정**(`agents.mjs`, `docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`): `agents.write` 를 담은
//    사람의 토큰으로 에이전트를 등록하고, 에이전트는 등록한 공개 키로 서명한 증서로 토큰을 받는다. 그 토큰의 범위는 권한 화면에서 정한 것이다.
// ⚠ **OpenID Connect**: `openid` 를 청하면 동의 화면의 「사용자」를 `sub` 로 담은 ID 토큰을 준다. 서명하지 않는다(시험용). 셸은 토큰 끝점에서 바로 받은
//    ID 토큰의 iss · aud · exp 만 본다.
// ⚠ **섞인 인증의 경로**(`/mixed/mcp`, ChatGPT 의 `securitySchemes`): 같은 인가 서버가 그 자원의 토큰도 준다. 그 경로는 토큰 없이도 열리고, 담긴
//    토큰이 틀리면 401 이다(`mixedGuard`). 도구마다의 판정은 `chatgpt.mjs` 가 `grantOf` 로 토큰을 찾아 한다.
// ⚠ 실제 인가 서버는 사람을 로그인시키고, 동의 화면에 클라이언트의 이름과 콜백의 호스트를 보이며, CIMD 를 가져올 때 사설 주소를 막는다.
//    여기서는 로그인이 없고 CIMD 문서를 어느 주소에서든 가져온다(시험용이라서다).
import { createHash, randomBytes } from "node:crypto";

import { AGENT_SCOPE, createAgentDesk } from "./agents.mjs";

const WRITE_TOOLS = new Set(["add_card", "complete_card"]);
const SCOPES = ["cards.read", "cards.write"];
const CODE_TTL_MS = 60_000;

const html = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const token = (prefix) => `${prefix}_${randomBytes(18).toString("base64url")}`;

export const createOAuth = ({ origin, tokenTtlSec }) =>
{
    const issuer = `${origin}/oauth`;
    const resource = `${origin}/secure/mcp`;
    const mixedResource = `${origin}/mixed/mcp`;
    const mixedMetadataUrl = `${origin}/.well-known/oauth-protected-resource/mixed/mcp`;
    const metadataUrl = `${origin}/.well-known/oauth-protected-resource/secure/mcp`;
    const clients = new Map();
    const codes = new Map();
    const access = new Map();
    const refresh = new Map();
    const stats = { authorized: {}, rejected: 0, refreshed: 0, revoked: 0 };
    const desk = createAgentDesk({ issuer });

    const challenge = () => `Bearer resource_metadata="${metadataUrl}", scope="${SCOPES.join(" ")}"`;

    /** 클라이언트를 찾는다. 등록한 번호이거나, 주소 꼴의 번호면 그 주소의 CIMD 문서를 가져온다 */
    const clientOf = async (clientId) =>
    {
        if (clients.has(clientId))
        {
            return clients.get(clientId);
        }

        if (!/^https?:\/\//.test(clientId))
        {
            return undefined;
        }

        const response = await fetch(clientId).catch(() => undefined);
        const document = response?.ok ? await response.json().catch(() => undefined) : undefined;

        return document?.client_id === clientId && Array.isArray(document.redirect_uris) ? { name: document.client_name ?? clientId, redirectUris: document.redirect_uris } : undefined;
    };

    const issue = (grant) =>
    {
        const accessToken = token("at");
        const refreshToken = token("rt");

        access.set(accessToken, { ...grant, expiresAt: Date.now() + tokenTtlSec * 1000 });
        refresh.set(refreshToken, grant);

        const openid = grant.subject !== undefined && grant.scope.split(" ").includes("openid")
            ? { id_token: [Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url"), Buffer.from(JSON.stringify({ iss: issuer, sub: grant.subject, aud: grant.clientId, exp: Math.floor(Date.now() / 1000) + 300 })).toString("base64url"), ""].join(".") }
            : {};

        return { access_token: accessToken, token_type: "Bearer", expires_in: tokenTtlSec, refresh_token: refreshToken, scope: grant.scope, ...openid };
    };

    const authorizeQuery = async (params) =>
    {
        const client = await clientOf(params.get("client_id") ?? "");

        if (client === undefined || !client.redirectUris.includes(params.get("redirect_uri")) || params.get("response_type") !== "code" || params.get("code_challenge_method") !== "S256" || (params.get("code_challenge") ?? "") === "")
        {
            return undefined;
        }

        return client;
    };

    const consentPage = (client, params) =>
    {
        const hidden = [...params.entries()].map(([name, value]) => `<input type="hidden" name="${html(name)}" value="${html(value)}">`).join("");
        const scopes = (params.get("scope") ?? "").split(" ").filter((scope) => SCOPES.includes(scope));

        return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>할 일 카드 연결</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem;color:#222}button{font-size:1rem;padding:.5rem 1rem;margin-right:.5rem}</style></head>
<body><h1>할 일 카드에 연결할까요?</h1>
<p>${html(client.name)}이 카드를 ${scopes.includes("cards.write") ? "보고 만들" : "볼"} 수 있게 돼요.${(params.get("scope") ?? "").split(" ").includes(AGENT_SCOPE) ? " 이 공간에 에이전트를 들일 수도 있어요. 에이전트의 권한은 이 앱에서 정해요." : ""}</p>
<p>돌아갈 곳: ${html(new URL(params.get("redirect_uri")).host)}</p>
<form method="post" action="/oauth/authorize">${hidden}${(params.get("scope") ?? "").split(" ").includes("openid") ? '<p><label>사용자 <input name="user" value="user-1"></label></p>' : ""}<button name="decision" value="allow">허용</button>${scopes.includes("cards.write") ? '<button name="decision" value="read-only">보기만 허락</button>' : ""}<button name="decision" value="deny">거절</button></form>
</body></html>`;
    };

    const metadata = () => ({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        registration_endpoint: `${issuer}/register`,
        revocation_endpoint: `${issuer}/revoke`,
        scopes_supported: [...SCOPES, "offline_access", "openid", AGENT_SCOPE],
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token", "client_credentials"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
        token_endpoint_auth_signing_alg_values_supported: ["ES256"],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
    });

    const tokenGrant = async (form) =>
    {
        if (form.get("grant_type") === "client_credentials")
        {
            const agent = await desk.authenticate(form);

            if (agent === undefined || form.get("resource") !== resource)
            {
                return { status: 401, body: { error: "invalid_client" } };
            }

            // ⚠ 에이전트의 토큰은 갱신 토큰 없이 준다. 끝나면 다시 서명해 받는다
            const { refresh_token: _none, ...issued } = issue({ clientId: agent.clientId, scope: desk.scopeOf(agent), resource, subject: agent.clientId, agent: true });

            return { status: 200, body: issued };
        }

        if (form.get("grant_type") === "authorization_code")
        {
            const code = form.get("code") ?? "";
            const grant = codes.get(code);

            codes.delete(code);

            const verified = grant !== undefined
                && grant.expiresAt > Date.now()
                && grant.clientId === form.get("client_id")
                && grant.redirectUri === form.get("redirect_uri")
                && grant.resource === form.get("resource")
                && createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url") === grant.challenge;

            return verified ? { status: 200, body: issue({ clientId: grant.clientId, scope: grant.scope, resource: grant.resource, ...(grant.subject === undefined ? {} : { subject: grant.subject }) }) } : { status: 400, body: { error: "invalid_grant" } };
        }

        if (form.get("grant_type") === "refresh_token")
        {
            const presented = form.get("refresh_token") ?? "";
            const grant = refresh.get(presented);

            if (grant === undefined || grant.clientId !== form.get("client_id") || (form.has("resource") && grant.resource !== form.get("resource")))
            {
                return { status: 400, body: { error: "invalid_grant" } };
            }

            refresh.delete(presented);
            stats.refreshed += 1;

            return { status: 200, body: issue(grant) };
        }

        return { status: 400, body: { error: "unsupported_grant_type" } };
    };

    /** `/secure/mcp` 의 문. 통과하면 `undefined`, 막으면 보낼 답이다 */
    const guard = (request, body) =>
    {
        const header = request.headers.authorization ?? "";
        const grant = header.startsWith("Bearer ") ? access.get(header.slice(7)) : undefined;

        if (grant === undefined || grant.expiresAt <= Date.now() || grant.resource !== resource)
        {
            stats.rejected += 1;

            return { status: 401, headers: { "www-authenticate": challenge() }, body: { error: "invalid_token" } };
        }

        const tool = body?.method === "tools/call" ? String(body.params?.name ?? "") : undefined;

        // ⚠ 에이전트는 이 앱이 권한 화면에서 준 만큼만 호출한다. 아무 권한도 받지 못한 에이전트는 카드를 보지도 못한다
        if (tool !== undefined && grant.agent === true && !grant.scope.split(" ").includes("cards.read"))
        {
            return { status: 403, headers: { "www-authenticate": `Bearer error="insufficient_scope", scope="cards.read", resource_metadata="${metadataUrl}"` }, body: { error: "insufficient_scope" } };
        }

        if (tool !== undefined && WRITE_TOOLS.has(tool) && !grant.scope.split(" ").includes("cards.write"))
        {
            return { status: 403, headers: { "www-authenticate": `Bearer error="insufficient_scope", scope="cards.write", resource_metadata="${metadataUrl}"` }, body: { error: "insufficient_scope" } };
        }

        if (tool !== undefined)
        {
            stats.authorized[tool] = (stats.authorized[tool] ?? 0) + 1;
        }

        return undefined;
    };

    /** 섞인 인증의 경로에 담긴 토큰. 없거나 끝났거나 다른 자원의 토큰이면 `undefined` 다 */
    const grantOf = (authorization) =>
    {
        const grant = typeof authorization === "string" && authorization.startsWith("Bearer ") ? access.get(authorization.slice(7)) : undefined;

        return grant !== undefined && grant.expiresAt > Date.now() && grant.resource === mixedResource ? grant : undefined;
    };

    /** 섞인 인증의 경로가 도구 결과에 담을 도전(`mcp/www_authenticate`). error · error_description 을 함께 담는다(OpenAI 문서) */
    const mixedChallenge = (error, scope) => `Bearer resource_metadata="${mixedMetadataUrl}", error="${error}", error_description="You need to login to continue", scope="${scope}"`;

    /** `/mixed/mcp` 의 문. 토큰이 없으면 지나고, 실렸는데 틀리면 401 이다 */
    const mixedGuard = (request) =>
    {
        const header = request.headers.authorization;

        if (header === undefined || grantOf(header) !== undefined)
        {
            return undefined;
        }

        stats.rejected += 1;

        return { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="${mixedMetadataUrl}", scope="${SCOPES.join(" ")}"` }, body: { error: "invalid_token" } };
    };

    /** OAuth 의 경로를 맡는다. 맡지 않는 주소면 `undefined` 다 */
    const handle = async (url, request, readText) =>
    {
        const path = url.pathname;

        if (path === "/.well-known/oauth-protected-resource/secure/mcp" && request.method === "GET")
        {
            return { status: 200, body: { resource, authorization_servers: [issuer], scopes_supported: SCOPES, resource_name: "할 일 카드" } };
        }

        if (path === "/.well-known/oauth-protected-resource/mixed/mcp" && request.method === "GET")
        {
            return { status: 200, body: { resource: mixedResource, authorization_servers: [issuer], scopes_supported: SCOPES, resource_name: "할 일 카드" } };
        }

        if (path === "/.well-known/oauth-authorization-server/oauth" && request.method === "GET")
        {
            return { status: 200, body: metadata() };
        }

        if (path === "/oauth/authorize" && request.method === "GET")
        {
            const client = await authorizeQuery(url.searchParams);

            return client === undefined ? { status: 400, body: { error: "invalid_request" } } : { status: 200, html: consentPage(client, url.searchParams) };
        }

        if (path === "/oauth/authorize" && request.method === "POST")
        {
            const form = new URLSearchParams(await readText());
            const client = await authorizeQuery(form);

            if (client === undefined)
            {
                return { status: 400, body: { error: "invalid_request" } };
            }

            const target = new URL(form.get("redirect_uri"));

            target.searchParams.set("state", form.get("state") ?? "");
            target.searchParams.set("iss", issuer);

            // ⚠ 「보기만 허락」은 사람이 범위 일부만 허용한 것이다. 청한 범위에서 `cards.write` 를 빼고 내준다(e2e 의 범위가 모자란 연결)
            const decision = form.get("decision");

            if (decision === "allow" || decision === "read-only")
            {
                const code = token("code");
                const scope = (form.get("scope") ?? "").split(" ").filter((name) => (SCOPES.includes(name) || name === "offline_access" || name === "openid" || name === AGENT_SCOPE) && !(decision === "read-only" && name === "cards.write")).join(" ");
                const subject = scope.split(" ").includes("openid") ? (form.get("user") ?? "").trim() || "user-1" : undefined;

                codes.set(code, { clientId: form.get("client_id"), redirectUri: form.get("redirect_uri"), challenge: form.get("code_challenge"), resource: form.get("resource") ?? "", scope, subject, expiresAt: Date.now() + CODE_TTL_MS });
                target.searchParams.set("code", code);
            }
            else
            {
                target.searchParams.set("error", "access_denied");
            }

            return { status: 302, headers: { location: target.toString() } };
        }

        if (path === "/oauth/token" && request.method === "POST")
        {
            return await tokenGrant(new URLSearchParams(await readText()));
        }

        if (path === "/oauth/register" && request.method === "POST" && request.headers.authorization !== undefined)
        {
            const presented = access.get(request.headers.authorization.replace(/^Bearer /, ""));
            // ⚠ 누가 등록하는지는 토큰의 범위(`agents.write`)로만 판정한다. 사람이든 그 범위를 받은 에이전트든 같다
            const owner = presented !== undefined && presented.expiresAt > Date.now() && presented.resource === resource ? presented : undefined;

            return desk.register(owner, JSON.parse((await readText()) || "{}"));
        }

        if (path.startsWith("/oauth/register/") && request.method === "DELETE")
        {
            return desk.remove(path.slice("/oauth/register/".length), request.headers.authorization);
        }

        if (path === "/secure/agents" && request.method === "GET")
        {
            return { status: 200, html: desk.page() };
        }

        if (path === "/secure/agents" && request.method === "POST")
        {
            const form = new URLSearchParams(await readText());

            desk.setPermission(form.get("clientId") ?? "", form.get("permission") ?? "");

            return { status: 303, headers: { location: "/secure/agents" } };
        }

        if (path === "/oauth/register" && request.method === "POST")
        {
            const body = JSON.parse((await readText()) || "{}");
            const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((uri) => typeof uri === "string") : [];

            if (redirectUris.length === 0 || (body.token_endpoint_auth_method ?? "none") !== "none")
            {
                return { status: 400, body: { error: "invalid_client_metadata" } };
            }

            const clientId = token("client");

            clients.set(clientId, { name: String(body.client_name ?? clientId), redirectUris });

            return { status: 201, body: { client_id: clientId, client_name: body.client_name, redirect_uris: redirectUris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] } };
        }

        if (path === "/oauth/revoke" && request.method === "POST")
        {
            const form = new URLSearchParams(await readText());

            access.delete(form.get("token") ?? "");
            refresh.delete(form.get("token") ?? "");
            stats.revoked += 1;

            return { status: 200, body: {} };
        }

        if (path === "/oauth/test/expire" && request.method === "POST")
        {
            for (const grant of access.values())
            {
                grant.expiresAt = 0;
            }

            return { status: 200, body: { expired: access.size } };
        }

        if (path === "/oauth/test/revoke" && request.method === "POST")
        {
            const revoked = access.size + refresh.size;

            access.clear();
            refresh.clear();

            return { status: 200, body: { revoked } };
        }

        if (path === "/oauth/test/stats" && request.method === "GET")
        {
            return { status: 200, body: { ...stats, tokens: access.size, agents: desk.list(), agentDesk: desk.stats } };
        }

        return undefined;
    };

    return { handle, guard, grantOf, mixedChallenge, mixedGuard, stats };
};
