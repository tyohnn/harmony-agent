// 본보기 앱의 에이전트 계정(docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md, 개발자 문서
// docs/developers/에이전트-계정.md). MCP 클라이언트(우리 창)에 일을 시키는 사람이 자기 앱 공간에 그 사람의 에이전트를 구성원으로 들이는 자리다.
//
// | 자리 | 무엇 |
// |---|---|
// | `POST /oauth/register` + `Authorization: Bearer <소유자의 토큰>` | 에이전트 등록(RFC 7591 의 처음 접근 토큰). 그 토큰이 `agents.write` 를 담아야 한다. 비밀을 주지 않고 공개 열쇠 주소(`jwks_uri`)를 받는다 |
// | `DELETE /oauth/register/<번호>` + `Authorization: Bearer <관리 토큰>` | 등록 지우기(RFC 7592) |
// | `POST /oauth/token` 의 `client_credentials` + `private_key_jwt` | 에이전트의 토큰. 등록한 공개 열쇠로 서명을 보고 갱신 토큰 없이 준다(MCP OAuth Client Credentials 확장) |
// | `GET` · `POST /secure/agents` | 앱의 관리자가 에이전트의 권한을 정하는 화면. 새 에이전트는 「권한 없음」으로 선다 |
//
// ⚠ **우리 쪽이 지키는 것**(개발자 문서 「앱이 지킬 것」): 새 에이전트는 권한 없이 서고, 권한은 이 앱의 화면에서만 준다. 에이전트는 등록한 사람(소유자)의
//    것으로 적는다. 소유자가 이 공간을 떠나면 그 사람의 에이전트도 끈다(이 본보기에는 공간의 구성원이 없어 끄는 일은 없다).
// ⚠ 이 화면은 로그인이 없다(시험용). 실제 앱은 공간의 관리자만 이 화면을 연다.
import { createPublicKey, randomBytes, verify } from "node:crypto";

export const AGENT_SCOPE = "agents.write";

const CLIENT_ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

/** 권한마다 토큰에 실을 범위 */
const PERMISSIONS = {
    none: { label: "권한 없음", scope: "" },
    read: { label: "카드 보기", scope: "cards.read" },
    write: { label: "카드 보기 · 만들기", scope: "cards.read cards.write" },
};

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

export const createAgentDesk = ({ issuer }) =>
{
    const agents = new Map();
    const usedJti = new Set();
    const stats = { registered: 0, removed: 0, tokens: 0, rejected: 0 };

    /** 소유자의 토큰(`owner`: 그 토큰의 사용자와 범위)으로 에이전트를 등록한다 */
    const register = (owner, body) =>
    {
        if (owner === undefined)
        {
            return { status: 401, body: { error: "invalid_token" } };
        }

        if (!owner.scope.split(" ").includes(AGENT_SCOPE))
        {
            return { status: 403, headers: { "www-authenticate": `Bearer error="insufficient_scope", scope="${AGENT_SCOPE}"` }, body: { error: "insufficient_scope" } };
        }

        if (body?.token_endpoint_auth_method !== "private_key_jwt" || typeof body.jwks_uri !== "string" || !/^https?:\/\//.test(body.jwks_uri) || typeof body.client_name !== "string")
        {
            return { status: 400, body: { error: "invalid_client_metadata" } };
        }

        const agent = { clientId: token("agent"), name: body.client_name.slice(0, 80), owner: owner.subject ?? "user-1", jwksUri: body.jwks_uri, registrationAccessToken: token("rat"), permission: "none", registeredAt: new Date().toISOString() };

        agents.set(agent.clientId, agent);
        stats.registered += 1;

        return {
            status: 201,
            body: {
                client_id: agent.clientId,
                client_name: agent.name,
                grant_types: ["client_credentials"],
                token_endpoint_auth_method: "private_key_jwt",
                jwks_uri: agent.jwksUri,
                registration_access_token: agent.registrationAccessToken,
                registration_client_uri: `${issuer}/register/${agent.clientId}`,
            },
        };
    };

    /** 관리 토큰으로 등록을 지운다 */
    const remove = (clientId, authorization) =>
    {
        const agent = agents.get(clientId);

        if (agent === undefined)
        {
            return { status: 404, body: { error: "없는 에이전트예요" } };
        }

        if (authorization !== `Bearer ${agent.registrationAccessToken}`)
        {
            return { status: 401, body: { error: "invalid_token" } };
        }

        agents.delete(clientId);
        stats.removed += 1;

        return { status: 204 };
    };

    /**
     * 토큰 요청의 증서를 확인한다(RFC 7523 §3). 등록한 공개 열쇠 주소에서 열쇠를 가져와 서명을 보고, 발급자 · 주체가 그 클라이언트이며 받는 이가 이 인가
     * 서버이고, 끝나지 않았고, 한 번만 쓰였는지 본다. 지나면 그 에이전트다.
     */
    const authenticate = async (form) =>
    {
        const [head, body, signature] = String(form.get("client_assertion") ?? "").split(".");
        const header = partOf(head);
        const claims = partOf(body);
        const agent = typeof claims?.sub === "string" ? agents.get(claims.sub) : undefined;

        if (form.get("client_assertion_type") !== CLIENT_ASSERTION_TYPE || header?.alg !== "ES256" || agent === undefined || claims.iss !== agent.clientId || ![issuer, `${issuer}/token`].includes(claims.aud) || typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now() || typeof claims.jti !== "string" || usedJti.has(claims.jti))
        {
            stats.rejected += 1;

            return undefined;
        }

        const jwks = await fetch(agent.jwksUri).then((response) => (response.ok ? response.json() : undefined)).catch(() => undefined);
        const jwk = jwks?.keys?.find((key) => key.kid === header.kid);
        const signed = jwk !== undefined && verify("sha256", Buffer.from(`${head}.${body}`), { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature ?? "", "base64url"));

        if (!signed)
        {
            stats.rejected += 1;

            return undefined;
        }

        usedJti.add(claims.jti);
        stats.tokens += 1;

        return agent;
    };

    /** 앱이 그 에이전트에게 준 범위 */
    const scopeOf = (agent) => PERMISSIONS[agent.permission]?.scope ?? "";

    const page = () =>
    {
        const rows = [...agents.values()].map((agent) => `<tr><td>${html(agent.name)}</td><td>${html(agent.owner)}</td><td>
<form method="post" action="/secure/agents"><input type="hidden" name="clientId" value="${html(agent.clientId)}">
<select name="permission" aria-label="${html(agent.name)}의 권한">${Object.entries(PERMISSIONS).map(([value, { label }]) => `<option value="${value}"${agent.permission === value ? " selected" : ""}>${label}</option>`).join("")}</select>
<button>저장</button></form></td></tr>`).join("");

        return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>에이전트 · 할 일 카드</title>
<style>body{font-family:system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem;color:#222}table{width:100%;border-collapse:collapse}td,th{padding:.5rem;border-bottom:1px solid #ddd;text-align:left}</style></head>
<body><h1>에이전트</h1><p>이 공간에 들어온 에이전트예요. 새 에이전트는 권한 없이 들어오고, 여기서 정한 만큼만 카드를 다뤄요.</p>
${agents.size === 0 ? "<p>아직 들어온 에이전트가 없어요.</p>" : `<table><thead><tr><th>이름</th><th>들인 사람</th><th>권한</th></tr></thead><tbody>${rows}</tbody></table>`}
</body></html>`;
    };

    const setPermission = (clientId, permission) =>
    {
        const agent = agents.get(clientId);

        if (agent !== undefined && permission in PERMISSIONS)
        {
            agent.permission = permission;
        }
    };

    const list = () => [...agents.values()].map(({ clientId, name, owner, permission }) => ({ clientId, name, owner, permission }));

    return { register, remove, authenticate, scopeOf, page, setPermission, list, stats };
};
