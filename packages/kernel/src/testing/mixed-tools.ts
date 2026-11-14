import { createMcpHandler, Server } from "@modelcontextprotocol/server";

/**
 * 시험 앱 서버의 섞인 인증 모드(ChatGPT 의 `securitySchemes`). 전송은 토큰 없이도 열리고, 도구마다 인증을 적는다. 커널 테스트만 쓴다.
 *
 * | 도구 | 인증 | 하는 일 |
 * |---|---|---|
 * | `list_cards` | `noauth` + `oauth2 cards.read` | 누구나 호출한다 |
 * | `add_card` | `oauth2 cards.write` | 토큰과 범위가 있어야 한다 |
 * | `whoami` | `oauth2 cards.read` · `openai/profile` | 연결한 계정 |
 * | `read_conversation` | 적지 않음 | 토큰이 없으면 오류 결과에 `mcp/www_authenticate` 를 싣는다 |
 * | `export_cards` | 적지 않음 | `cards.write` 가 없으면 `insufficient_scope` 도전을 싣는다 |
 * | `secret_tool` | 적지 않음 · `openai/visibility: private` | 화면만 호출한다 |
 */
export interface MixedGrant
{
    readonly scope: string;
    readonly resource: string;
    readonly expiresAt: number;
}

const noauth = { type: "noauth" };

const oauth = (...scopes: ReadonlyArray<string>) => ({ type: "oauth2", scopes });

export const MIXED_TOOLS = [
    { name: "list_cards", inputSchema: { type: "object" as const }, annotations: { readOnlyHint: true }, _meta: { securitySchemes: [noauth, oauth("cards.read")] } },
    { name: "add_card", inputSchema: { type: "object" as const }, _meta: { securitySchemes: [oauth("cards.write")] } },
    { name: "whoami", inputSchema: { type: "object" as const }, annotations: { readOnlyHint: true }, _meta: { securitySchemes: [oauth("cards.read")], "openai/profile": true } },
    { name: "read_conversation", inputSchema: { type: "object" as const }, annotations: { readOnlyHint: true }, _meta: {} },
    { name: "export_cards", inputSchema: { type: "object" as const }, _meta: {} },
    { name: "secret_tool", inputSchema: { type: "object" as const }, annotations: { readOnlyHint: true }, _meta: { "openai/visibility": "private" } },
];

const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });

/**
 * 섞인 인증의 MCP 처리기. 요청의 `Authorization` 으로 시험 앱 서버가 내준 토큰(`access`)을 찾는다. 끝났거나 다른 자원의 토큰은 없는 것이다.
 * `calls` 에 서버에 닿은 도구 이름과 받은 `_meta` 를 남긴다.
 */
export const mixedHandler = (base: () => string, access: ReadonlyMap<string, MixedGrant>, calls: Array<{ readonly name: string; readonly meta: unknown }>) =>
{
    const challenge = (extra: string) => ({ ...text("연결이 필요해요."), isError: true, _meta: { "mcp/www_authenticate": [`Bearer resource_metadata="${base()}/.well-known/oauth-protected-resource/mcp", ${extra}`] } });

    const grantOf = (authorization: string | null): MixedGrant | undefined =>
    {
        const found = authorization?.startsWith("Bearer ") === true ? access.get(authorization.slice(7)) : undefined;

        return found === undefined || found.expiresAt <= Date.now() || found.resource !== `${base()}/mcp` ? undefined : found;
    };

    return createMcpHandler(() =>
    {
        const server = new Server({ name: "mixed", version: "0" }, { capabilities: { tools: {} } });

        server.setRequestHandler("tools/list", async () => ({ tools: MIXED_TOOLS }));
        server.setRequestHandler("tools/call", async (request, ctx) =>
        {
            const grant = grantOf(ctx.http?.req?.headers.get("authorization") ?? null);
            const scopes = grant?.scope.split(" ") ?? [];

            calls.push({ name: request.params.name, meta: request.params._meta });

            switch (request.params.name)
            {
                case "whoami":
                    return grant === undefined ? challenge("error=\"invalid_token\"") : { ...text("김하나"), structuredContent: { id: "u1", name: "김하나", email: "hana@example.com" } };
                case "read_conversation":
                    return grant === undefined ? challenge("error=\"invalid_token\", error_description=\"You need to login to continue\"") : text("읽었어요");
                case "export_cards":
                    return scopes.includes("cards.write") ? text("내보냈어요") : challenge("error=\"insufficient_scope\", scope=\"cards.write\"");
                default:
                    return text(`${request.params.name} 했어요`);
            }
        });

        return server;
    });
};
