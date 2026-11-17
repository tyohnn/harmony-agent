import { Option, Schema } from "effect";

import { scopeUnion } from "./oauth-flow";

/**
 * 연결한 사람이 인가 서버에서 누구인가(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md` 「계정 연결」).
 * 사람이 자기 줄을 맺을 때 인가 서버가 OpenID Connect 를 받으면 `openid` 를 함께 청하고, 토큰 끝점이 준 ID 토큰의 `sub` 를 줄에 적는다. 채널의 증서는
 * 구성원 목록을 이 값으로 담는다. 양쪽의 이메일이 같다고 가정하지 않는다.
 *
 * ⚠ **서명을 확인하지 않는다.** ID 토큰을 사람의 브라우저가 아니라 토큰 끝점에서 TLS 로 바로 받았기 때문이다(OpenID Connect Core 3.1.3.7 의 6번:
 *    토큰 끝점과 직접 주고받은 ID 토큰은 TLS 의 서버 확인으로 서명 확인을 대신할 수 있다). 대신 `iss` · `aud` · `exp` 는 비교한다.
 * ⚠ ID 토큰 자체는 금고에도 DB 에도 두지 않는다. 이름 · 이메일 같은 칸을 우리가 들 이유가 없다.
 * ⚠ 인가 서버가 `openid` 를 알리지 않으면 청하지 않는다. 그 앱의 사람의 줄은 사용자 번호 없이 실행되고, 채널의 증서에는 담기지 않는다.
 */
export const OPENID = "openid";

/** 인가 서버가 `openid` 를 알렸으면 청하는 범위에 더한다 */
export const withOpenId = (scope: string | undefined, serverScopes: ReadonlyArray<string> | undefined): string | undefined =>
    (serverScopes ?? []).includes(OPENID) ? scopeUnion(scope, OPENID) : scope;

const Claims = Schema.Struct({
    iss: Schema.String,
    sub: Schema.String,
    aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
    exp: Schema.Number,
});

const decodeClaims = Schema.decodeUnknownOption(Schema.fromJsonString(Claims));

/** base64url 을 텍스트로. 브라우저에서도 읽히게 `Buffer` 를 쓰지 않는다. 모양이 틀리면 `undefined` 다 */
const fromBase64Url = (text: string): string | undefined =>
{
    try
    {
        const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));

        return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
    }
    catch
    {
        return undefined;
    }
};

/** 토큰 끝점이 준 ID 토큰의 `sub`. 모양 · 발급자 · 받는 이 · 끝나는 때가 맞지 않으면 `undefined` 다 */
export const idTokenSubject = (idToken: string, expected: { readonly issuer: string; readonly clientId: string; readonly now: Date }): string | undefined =>
{
    const parts = idToken.split(".");
    const payload = parts.length === 3 ? parts[1] : undefined;
    const json = payload === undefined || payload === "" ? undefined : fromBase64Url(payload);
    const claims = json === undefined ? Option.none() : decodeClaims(json);

    if (Option.isNone(claims))
    {
        return undefined;
    }

    const { iss, sub, aud, exp } = claims.value;
    const audiences = typeof aud === "string" ? [aud] : aud;

    if (iss !== expected.issuer || !audiences.includes(expected.clientId) || exp * 1000 <= expected.now.getTime() || sub === "")
    {
        return undefined;
    }

    return sub;
};
