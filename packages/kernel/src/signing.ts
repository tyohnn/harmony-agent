import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { Option, Schema } from "effect";

/**
 * 서버의 비밀로 서명하고 확인하는 한 자리. 앱의 열쇠(`grants.ts`) · 화면 샌드박스의 주소(`widget-sandbox.ts`) · 파일 내려받기 주소
 * (`app-files.ts`) · 로컬 로그인의 쿠키(`auth/local.ts`)가 함께 쓴다.
 *
 * ⚠ **쓰임새마다 비밀이 다르다.** `KERNEL_APP_SECRET` 하나에서 쓰임새 이름으로 HMAC 을 걸어 나눈다. 한 쓰임새의 서명을 다른 창구에
 *    내도 맞지 않는다. 앱의 열쇠는 처음부터 비밀을 그대로 써 왔으므로 `raw` 로 둔다(바꾸면 이미 나간 열쇠가 모두 끊긴다).
 * ⚠ 비밀이 없으면 프로세스마다 무작위로 짓는다. 서버를 다시 띄우면 이전의 서명은 모두 맞지 않는다.
 * ⚠ 서명은 언제나 길이를 먼저 보고 `timingSafeEqual` 로 견준다.
 */
type Purpose = "raw" | "os-playground/widget-sandbox" | "os-playground/file-url" | "os-playground/github-install";

const holder = globalThis as typeof globalThis & { osPlaygroundSecrets?: Map<Purpose, Buffer> };

/** `KERNEL_APP_SECRET` 값에서 쓰임새의 비밀을 짓는다. 값이 비면 `undefined` 다(그때는 `serverSecret` 이 무작위로 짓는다) */
export const deriveSecret = (purpose: Purpose, fromEnv: string): Buffer | undefined =>
{
    if (fromEnv === "")
    {
        return undefined;
    }

    return purpose === "raw" ? Buffer.from(fromEnv, "utf8") : createHmac("sha256", fromEnv).update(purpose).digest();
};

/** 이 프로세스의 쓰임새마다의 비밀. 처음 읽을 때 `process.env` 에서 짓고 프로세스가 끝날 때까지 둔다 */
export const serverSecret = (purpose: Purpose): Buffer =>
{
    holder.osPlaygroundSecrets ??= new Map();

    const cached = holder.osPlaygroundSecrets.get(purpose);

    if (cached !== undefined)
    {
        return cached;
    }

    const made = deriveSecret(purpose, process.env.KERNEL_APP_SECRET ?? "") ?? randomBytes(32);

    holder.osPlaygroundSecrets.set(purpose, made);

    return made;
};

/** 본문의 서명(base64url) */
export const signature = (secret: Buffer, body: string): string => createHmac("sha256", secret).update(body).digest("base64url");

/** 받은 서명이 본문의 서명과 같은가 */
export const signatureMatches = (secret: Buffer, body: string, given: string): boolean =>
{
    const expected = Buffer.from(signature(secret, body));
    const received = Buffer.from(given);

    return expected.length === received.length && timingSafeEqual(expected, received);
};

/** 값을 JSON 으로 담아 서명한 토큰(`본문.서명`) */
export const sealClaims = (secret: Buffer, claims: Readonly<Record<string, unknown>>): string =>
{
    const body = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");

    return `${body}.${signature(secret, body)}`;
};

const decodeClaims = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));

/** 서명이 맞는 토큰의 값. 꼴이 틀리거나 서명이 맞지 않으면 `undefined` 다. 끝나는 때는 읽는 쪽이 본다 */
export const openClaims = (secret: Buffer, token: string): Record<string, unknown> | undefined =>
{
    const [body, given, ...rest] = token.split(".");

    if (body === undefined || given === undefined || rest.length > 0 || !signatureMatches(secret, body, given))
    {
        return undefined;
    }

    return Option.getOrUndefined(decodeClaims(Buffer.from(body, "base64url").toString("utf8")));
};
