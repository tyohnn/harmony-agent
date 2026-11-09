import { Option, Schema } from "effect";

import { disconnectConnector, startConnectorConnect, type ConnectorConnectFailure } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 커넥터의 MCP 서버에 OAuth 로 연결하기(B2, ChatGPT 의 「Reconnect」). `POST` 는 인가 주소를 돌려주고 화면이 그리로 간다. `DELETE` 는 연결을 끊는다.
 * 커넥터의 주인만 부르고, 아니면 404 다(남의 커넥터가 있는지 드러내지 않는다).
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 200 | `{ authorizationUrl }` · 끊었다 |
 * | 404 | 커넥터가 없거나 내 것이 아니다 |
 * | 422 | 지켜지지 않는 서버 · 인가 서버를 찾지 못함 · 동적 등록을 받지 않음 · 등록 실패 |
 * | 503 | 금고의 열쇠가 없거나 콘솔의 바깥 주소(`OS_CONSOLE_URL`)가 정해지지 않았다 |
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ returnTo: Schema.optionalKey(Schema.String) });

const REASONS: Partial<Record<ConnectorConnectFailure, string>> = {
    unprotected: "이 서버는 로그인 없이 열려 있어 연결할 것이 없어요.",
    "no-registration": "인가 서버가 동적 등록을 받지 않아요. 인가 서버에 동적 등록을 켜 주세요.",
    registration: "인가 서버에 등록하지 못했어요. 잠시 뒤 다시 해 주세요.",
};

const statusOf = (reason: ConnectorConnectFailure): 404 | 422 | 503 => (reason === "missing" || reason === "forbidden" ? 404 : reason === "vault" || reason === "unconfigured" ? 503 : 422);

const messageOf = (reason: ConnectorConnectFailure): string =>
    reason === "missing" || reason === "forbidden" ? "커넥터를 찾지 못했어요." : reason === "vault" || reason === "unconfigured" ? "지금은 연결할 수 없어요. 잠시 뒤 다시 연결해 주세요." : REASONS[reason] ?? "인가 서버를 찾지 못했어요. 서버의 OAuth 설정을 확인해 주세요.";

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const returnTo = Option.isSome(body) ? body.value.returnTo : undefined;
    const started = await startConnectorConnect((await params).id, returnTo === undefined ? {} : { returnTo }, kernel);

    return started.ok ? Response.json({ authorizationUrl: started.authorizationUrl }) : Response.json({ error: messageOf(started.reason) }, { status: statusOf(started.reason) });
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const result = await disconnectConnector((await params).id, kernel);

    return result === "missing" || result === "forbidden" ? Response.json({ error: "커넥터를 찾지 못했어요." }, { status: 404 }) : Response.json({ result });
});
