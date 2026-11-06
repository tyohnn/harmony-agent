// 본보기 앱의 OAuth 보호 모드(7b-2). 같은 MCP 서버를 `/secure/mcp` 에 한 벌 더 세우고, 그 자리는 Bearer 토큰이 있어야 연다. 토큰은 같은
// 프로세스 안의 작은 인가 서버(`/oauth/*`)가 준다. e2e 가 인터넷 없이 「연결하기」의 흐름을 끝까지 돌리려고 둔 **시험용**이다.
//
// | 자리 | 무엇 |
// |---|---|
// | `GET /.well-known/oauth-protected-resource/secure/mcp` | 보호 자원 메타데이터(RFC 9728). 인가 서버는 `/oauth` 하나다 |
// | `GET /.well-known/oauth-authorization-server/oauth` | 인가 서버 메타데이터(RFC 8414). issuer 에 경로가 있어 경로를 끼운 주소에 선다 |
// | `GET` · `POST /oauth/authorize` | 동의 화면과 그 답. 허용하면 code · state · iss 를 실어 콜백으로 넘긴다(RFC 9207) |
// | `POST /oauth/token` | 인가 코드(PKCE S256 · redirect_uri · resource 를 견준다)와 갱신(갱신 토큰을 돌려 새로 준다), 채널의 신원 증서(JWT bearer, RFC 7523) |
// | `POST /oauth/register` | 동적 등록(RFC 7591). 공개 클라이언트만 받는다 |
// | `POST /oauth/revoke` | 철회(RFC 7009) |
// | `POST /oauth/test/expire` · `POST /oauth/test/revoke` · `GET /oauth/test/stats` | 시험의 손잡이: 접근 토큰을 끝내기, 모두 철회하기, 토큰으로 부른 도구의 수 |
//
// ⚠ 범위는 `cards.read`(보기 · 화면 · 대화 읽기)와 `cards.write`(만들기 · 끝내기)다. 401 의 도전이 둘 다 청하고, 쓰는 도구를 `cards.read`
//    만 가진 토큰으로 부르면 403 `insufficient_scope` 로 답한다.
// ⚠ 토큰과 코드와 클라이언트는 이 프로세스의 메모리에만 있다. 서버가 다시 뜨면 모두 사라져 창은 「다시 연결」을 보게 된다.
// ⚠ **채널의 신원**(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`): 믿는 창의 주소를
//    `SAMPLE_APP_TRUSTED_ISSUERS`(쉼표로 여럿)에 적으면, 그 창이 `<창>/oauth/jwks.json` 의 열쇠로 서명한 증서를 받아 짧은 토큰(갱신 토큰 없음)을 준다.
//    서명 · 발급자 · 받는 이(이 토큰 끝점) · 끝나는 때 · 한 번 쓰는 번호를 확인하고, 증서의 구성원(`os:audience`)과 맺지 않은 사람의 수(`os:unlinked`)를
//    토큰에 묶는다. 실제 앱은 요청마다 그 구성원 모두가 볼 수 있는 행만 돌려준다. 이 본보기는 카드에 주인이 없어 거르지 않고 `/oauth/test/stats` 에 남기기만 한다.
// ⚠ **OpenID Connect**: `openid` 를 청하면 동의 화면의 「사용자」를 `sub` 로 실은 ID 토큰을 준다. 서명하지 않는다(시험용). 창은 토큰 끝점에서 바로 받은
//    ID 토큰의 iss · aud · exp 만 본다.
// ⚠ **섞인 인증의 자리**(`/mixed/mcp`, ChatGPT 의 `securitySchemes`): 같은 인가 서버가 그 자원의 토큰도 준다. 그 자리는 토큰 없이도 열리고, 실린
//    토큰이 틀리면 401 이다(`mixedGuard`). 도구마다의 판정은 `chatgpt.mjs` 가 `grantOf` 로 토큰을 찾아 한다.
// ⚠ 실제 인가 서버는 사람을 로그인시키고, 동의 화면에 클라이언트의 이름과 콜백의 호스트를 보이며, CIMD 를 가져올 때 사설 주소를 막는다.
//    여기서는 로그인이 없고 CIMD 문서를 어느 주소에서든 가져온다(시험용이라서다).
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";

const WRITE_TOOLS = new Set(["add_card", "complete_card"]);
const SCOPES = ["cards.read", "cards.write"];
const CODE_TTL_MS = 60_000;
const JWT_BEARER = "urn:ietf:params:oauth:grant-type:jwt-bearer";

const html = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const token = (prefix) => `${prefix}_${randomBytes(18).toString("base64url")}`;

const partOf = (part) =>
{
    try
    {
        return JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8"));
    }
    catch
    {
        return undefined;
    }
};

export const createOAuth = ({ origin, tokenTtlSec, trustedIssuers = [] }) =>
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
    const stats = { authorized: {}, rejected: 0, refreshed: 0, revoked: 0, assertions: [] };
    const usedJti = new Set();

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

    /** 채널의 신원 증서를 확인한다. 믿는 발급자의 JWKS 열쇠로 서명을 보고, 받는 이 · 끝나는 때 · 한 번 쓰는 번호를 본다. 지나면 그 칸들이다 */
    const asserted = async (assertion) =>
    {
        const [head, body, signature] = String(assertion ?? "").split(".");
        const header = partOf(head);
        const claims = partOf(body);

        if (header?.alg !== "ES256" || claims === undefined || !trustedIssuers.includes(claims.iss) || claims.aud !== `${issuer}/token` || typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now() || typeof claims.jti !== "string" || usedJti.has(claims.jti))
        {
            return undefined;
        }

        const jwks = await fetch(`${claims.iss}/oauth/jwks.json`).then((response) => (response.ok ? response.json() : undefined)).catch(() => undefined);
        const jwk = jwks?.keys?.find((key) => key.kid === header.kid);
        const signed = jwk !== undefined && verify("sha256", Buffer.from(`${head}.${body}`), { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature ?? "", "base64url"));

        if (!signed)
        {
            return undefined;
        }

        usedJti.add(claims.jti);

        return claims;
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
<p>${html(client.name)}이 카드를 ${scopes.includes("cards.write") ? "보고 만들" : "볼"} 수 있게 돼요.</p>
<p>돌아갈 곳: ${html(new URL(params.get("redirect_uri")).host)}</p>
<form method="post" action="/oauth/authorize">${hidden}${(params.get("scope") ?? "").split(" ").includes("openid") ? '<p><label>사용자 <input name="user" value="user-1"></label></p>' : ""}<button name="decision" value="allow">허용</button><button name="decision" value="deny">거절</button></form>
</body></html>`;
    };

    const metadata = () => ({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        registration_endpoint: `${issuer}/register`,
        revocation_endpoint: `${issuer}/revoke`,
        scopes_supported: [...SCOPES, "offline_access", "openid"],
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token", ...(trustedIssuers.length === 0 ? [] : [JWT_BEARER])],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
    });

    const tokenGrant = async (form) =>
    {
        if (form.get("grant_type") === JWT_BEARER)
        {
            const claims = await asserted(form.get("assertion"));

            if (claims === undefined || form.get("resource") !== resource)
            {
                return { status: 400, body: { error: "invalid_grant" } };
            }

            const audience = Array.isArray(claims["os:audience"]) ? claims["os:audience"].filter((item) => typeof item === "string") : [];
            const scope = typeof claims.scope === "string" ? claims.scope.split(" ").filter((name) => SCOPES.includes(name)).join(" ") : "cards.read";

            stats.assertions.push({ sub: claims.sub, act: claims.act?.sub, channel: claims["os:channel"], audience, unlinked: claims["os:unlinked"] ?? 0 });

            const { refresh_token: _none, ...issued } = issue({ clientId: claims.iss, scope, resource, audience, unlinked: claims["os:unlinked"] ?? 0 });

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

    /** 섞인 인증의 자리에 실린 토큰. 없거나 끝났거나 다른 자원의 토큰이면 `undefined` 다 */
    const grantOf = (authorization) =>
    {
        const grant = typeof authorization === "string" && authorization.startsWith("Bearer ") ? access.get(authorization.slice(7)) : undefined;

        return grant !== undefined && grant.expiresAt > Date.now() && grant.resource === mixedResource ? grant : undefined;
    };

    /** 섞인 인증의 자리가 도구 결과에 실을 도전(`mcp/www_authenticate`). error · error_description 을 함께 싣는다(OpenAI 문서) */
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

    /** OAuth 의 자리를 맡는다. 맡지 않는 주소면 `undefined` 다 */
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

            if (form.get("decision") === "allow")
            {
                const code = token("code");
                const scope = (form.get("scope") ?? "").split(" ").filter((name) => SCOPES.includes(name) || name === "offline_access" || name === "openid").join(" ");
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
            return { status: 200, body: { ...stats, tokens: access.size } };
        }

        return undefined;
    };

    return { handle, guard, grantOf, mixedChallenge, mixedGuard, stats };
};
