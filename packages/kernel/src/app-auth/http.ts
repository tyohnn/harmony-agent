import { Option, Schema } from "effect";

import { guardedFetch } from "../egress";

/**
 * OAuth 흐름이 인가 서버 · 앱 서버를 호출하는 자리(7b-2). 기다림은 10초까지이고, 답은 JSON 으로 읽되 읽지 못해도 던지지 않는다.
 *
 * ⚠ 모두 관문(`egress.ts`)을 지난다. 고용한 에이전트에서는 안쪽 주소(사설 · 루프백 · 링크 로컬)를 호출하지 않고, 넘겨주기도 걸음마다 판정한다. 막히면 닿지 않은 것(상태 0)이다.
 * ⚠ 토큰 끝점과 등록 끝점은 넘겨주기(redirect)를 따라가지 않는다. 따라가면 코드 · 갱신 토큰 · 비밀이 다른 주소로 다시 실려 나간다.
 */
const TIMEOUT_MS = 10_000;

export interface HttpAnswer
{
    readonly status: number;
    readonly headers: Headers;
    readonly body: unknown;
}

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const readBody = async (response: Response): Promise<unknown> =>
{
    const text = await response.text().catch(() => "");

    if (text === "")
    {
        return undefined;
    }

    return Option.getOrUndefined(decodeJson(text));
};

/** 주소를 호출한다. 닿지 않거나 늦으면 상태 0 이다 */
export const call = async (url: string, init: RequestInit = {}): Promise<HttpAnswer> =>
{
    try
    {
        const response = await guardedFetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

        return { status: response.status, headers: response.headers, body: await readBody(response) };
    }
    catch
    {
        return { status: 0, headers: new Headers(), body: undefined };
    }
};

/** JSON 문서를 읽는다(메타데이터) */
export const getJson = async (url: string): Promise<HttpAnswer> => call(url, { headers: { accept: "application/json" } });

/** 토큰 · 철회 끝점에 폼을 보낸다. 클라이언트 비밀이 있으면 정해진 방식으로 싣는다 */
export const postForm = async (url: string, form: Readonly<Record<string, string>>, client: { readonly clientId: string; readonly clientSecret?: string; readonly auth: "none" | "client_secret_basic" | "client_secret_post" }): Promise<HttpAnswer> =>
{
    const body = new URLSearchParams(form);
    const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };

    if (client.clientSecret !== undefined && client.auth === "client_secret_post")
    {
        body.set("client_secret", client.clientSecret);
    }

    if (client.clientSecret !== undefined && client.auth === "client_secret_basic")
    {
        const pair = `${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.clientSecret)}`;

        headers.authorization = `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
    }

    return call(url, { method: "POST", headers, body: body.toString(), redirect: "error" });
};

/** 등록 끝점에 JSON 을 보낸다. 에이전트의 등록은 소유자의 토큰을 처음 접근 토큰으로 싣는다(RFC 7591 §3) */
export const postJson = async (url: string, body: unknown, headers: Readonly<Record<string, string>> = {}): Promise<HttpAnswer> =>
    call(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", ...headers }, body: JSON.stringify(body), redirect: "error" });

/** 도전 파일을 읽은 결과. 글이 왔거나(200) · 없거나(넘겨주기 · 4xx) · 지금 읽지 못했다(5xx · 늦음 · 닿지 않음 · 막힌 주소) */
export type ChallengeFetch = { readonly kind: "body"; readonly body: string } | { readonly kind: "missing" } | { readonly kind: "unreadable" };

/**
 * 도메인 소유 확인의 도전 파일을 읽는다(7c).
 *
 * ⚠ 넘겨주기를 따라가지 않고 없는 것으로 본다. 따라가면 다른 도메인에 둔 토큰으로 그 도메인을 확인하게 된다. 글은 4KB 까지만 본다.
 * ⚠ 「없음」과 「지금 읽지 못함」을 가른다. 다시 확인할 때 잠깐의 장애로 확인을 풀지 않기 위해서다.
 */
export const getChallenge = async (url: string): Promise<ChallengeFetch> =>
{
    try
    {
        const response = await guardedFetch(url, { headers: { accept: "text/plain" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });

        if (response.status === 200)
        {
            return { kind: "body", body: (await response.text()).slice(0, 4096) };
        }

        return response.status >= 300 && response.status < 500 ? { kind: "missing" } : { kind: "unreadable" };
    }
    catch
    {
        return { kind: "unreadable" };
    }
};
