import { createPublicKey, randomBytes, verify } from "node:crypto";

/**
 * 시험 인가 서버의 에이전트 창구(2026-11-06). `oauth-app.ts` 가 쓴다. 앱의 소유자가 자기 토큰(등록 범위를 담은)으로 에이전트를 등록하고(RFC 7591 의
 * 처음 접근 토큰), 에이전트는 등록한 공개 열쇠로 서명한 증서로 토큰을 받으며(`client_credentials` + `private_key_jwt`), 관리 토큰으로 등록을 지운다(RFC 7592).
 *
 * ⚠ 등록은 비밀을 주지 않고 공개 열쇠 주소만 받는다. 열쇠는 테스트가 넘긴 `jwks` 로 그 주소에서 찾는다(커널 테스트에는 창이 떠 있지 않다).
 */
type Jwks = { readonly keys: ReadonlyArray<Readonly<Record<string, string>>> };

export interface AgentDeskOptions
{
    /** 등록을 허락하는 범위 */
    readonly scope: string;
    /** 공개 열쇠 주소에서 열쇠를 찾는다 */
    readonly jwks: (uri: string) => Jwks | undefined;
}

export interface AgentClient
{
    readonly clientId: string;
    readonly name: string;
    /** 등록한 소유자(그 토큰의 사용자) */
    readonly owner: string;
    readonly jwksUri: string;
    readonly registrationAccessToken: string;
}

export interface AgentDesk
{
    readonly clients: Map<string, AgentClient>;
    /** 받은 증서의 칸 */
    readonly assertions: Array<Readonly<Record<string, unknown>>>;
    /** 등록. 소유자의 토큰(`owner`: 그 토큰의 사용자와 범위)이 없거나 범위가 모자라면 거절한다 */
    readonly register: (owner: { readonly subject: string; readonly scope: string } | undefined, body: unknown, base: string) => { readonly status: number; readonly body: unknown };
    /** 등록 지우기. 관리 토큰이 맞아야 한다 */
    readonly remove: (clientId: string, authorization: string | undefined) => number;
    /** 토큰 요청의 증서를 확인하고 그 클라이언트를 돌려준다 */
    readonly authenticate: (form: URLSearchParams, issuer: string) => AgentClient | undefined;
}

const partOf = (part: string | undefined): Record<string, unknown> | undefined =>
{
    try
    {
        const read: unknown = JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8"));

        return typeof read === "object" && read !== null ? read as Record<string, unknown> : undefined;
    }
    catch
    {
        return undefined;
    }
};

const field = (body: unknown, name: string): unknown => (typeof body === "object" && body !== null && name in body ? (body as Record<string, unknown>)[name] : undefined);

export const agentDesk = (options: AgentDeskOptions): AgentDesk =>
{
    const clients = new Map<string, AgentClient>();
    const assertions: Array<Readonly<Record<string, unknown>>> = [];
    const usedJti = new Set<string>();

    return {
        clients,
        assertions,
        register: (owner, body, base) =>
        {
            if (owner === undefined)
            {
                return { status: 401, body: { error: "invalid_token" } };
            }

            if (!owner.scope.split(" ").includes(options.scope))
            {
                return { status: 403, body: { error: "insufficient_scope" } };
            }

            const jwksUri = field(body, "jwks_uri");

            if (field(body, "token_endpoint_auth_method") !== "private_key_jwt" || typeof jwksUri !== "string")
            {
                return { status: 400, body: { error: "invalid_client_metadata" } };
            }

            const client: AgentClient = {
                clientId: `agent_${randomBytes(6).toString("hex")}`,
                name: String(field(body, "client_name") ?? ""),
                owner: owner.subject,
                jwksUri,
                registrationAccessToken: `rat_${randomBytes(12).toString("hex")}`,
            };

            clients.set(client.clientId, client);

            return {
                status: 201,
                body: {
                    client_id: client.clientId,
                    client_name: client.name,
                    grant_types: ["client_credentials"],
                    token_endpoint_auth_method: "private_key_jwt",
                    jwks_uri: jwksUri,
                    registration_access_token: client.registrationAccessToken,
                    registration_client_uri: `${base}/as/register/${client.clientId}`,
                },
            };
        },
        remove: (clientId, authorization) =>
        {
            const client = clients.get(clientId);

            if (client === undefined)
            {
                return 404;
            }

            if (authorization !== `Bearer ${client.registrationAccessToken}`)
            {
                return 401;
            }

            clients.delete(clientId);

            return 204;
        },
        authenticate: (form, issuer) =>
        {
            const [head, body, signature] = (form.get("client_assertion") ?? "").split(".");
            const header = partOf(head);
            const claims = partOf(body);
            const client = typeof claims?.sub === "string" ? clients.get(claims.sub) : undefined;
            const jwk = client === undefined ? undefined : options.jwks(client.jwksUri)?.keys.find((key) => key.kid === header?.kid);

            if (form.get("client_assertion_type") !== "urn:ietf:params:oauth:client-assertion-type:jwt-bearer" || header?.alg !== "ES256" || claims === undefined || client === undefined || jwk === undefined || signature === undefined)
            {
                return undefined;
            }

            const signed = verify("sha256", Buffer.from(`${head}.${body}`), { key: createPublicKey({ key: { ...jwk }, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
            const jti = typeof claims.jti === "string" ? claims.jti : "";

            if (!signed || claims.iss !== client.clientId || claims.aud !== issuer || typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now() || jti === "" || usedJti.has(jti))
            {
                return undefined;
            }

            usedJti.add(jti);
            assertions.push(claims);

            return client;
        },
    };
};
