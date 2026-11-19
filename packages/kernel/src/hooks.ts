import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * 들어오는 웹훅의 서명. 배포된 에이전트마다 비밀 하나를 두고, 보내는 쪽이 그 비밀로 서명한 요청만 받는다.
 *
 * ⚠ **모양은 Standard Webhooks 다.** Managed Agents 가 내보내는 웹훅이 이 모양이라, 같은 도구(`standardwebhooks` · SDK 의
 *    `unwrap()`)로 서명해 보낼 수 있다. 머리는 `webhook-id` · `webhook-timestamp`(초) · `webhook-signature` 셋이고, 서명은
 *    `v1,<base64(HMAC-SHA256(비밀의 바이트, "번호.시각.본문"))>` 이며 공백으로 여럿을 실을 수 있다.
 * ⚠ **견주기는 시간이 일정하다**(`timingSafeEqual`). 글자로 견주면 앞에서부터 맞은 길이만큼 빨리 끝나 서명을 한 글자씩 맞혀 볼 수 있다.
 * ⚠ 5분보다 오래되었거나 앞선 시각은 받지 않는다. 가로챈 요청을 나중에 다시 보내는 일을 막는다. 같은 번호를 다시 보낸 것은
 *    DB 가 막는다(같은 웹훅 이벤트 번호는 한 번만 실행으로 잡힌다).
 */
const PREFIX = "whsec_";
const TOLERANCE_SECONDS = 5 * 60;

export interface HookHeaders
{
    readonly id: string | null;
    readonly timestamp: string | null;
    readonly signature: string | null;
}

export type HookVerdict = "ok" | "missing" | "stale" | "invalid";

export const newHookSecret = (): string => `${PREFIX}${randomBytes(32).toString("base64")}`;

const keyOf = (secret: string): Buffer => Buffer.from(secret.startsWith(PREFIX) ? secret.slice(PREFIX.length) : secret, "base64");

const digest = (secret: string, id: string, timestamp: string, body: string): Buffer =>
    createHmac("sha256", keyOf(secret)).update(`${id}.${timestamp}.${body}`).digest();

/** 보내는 쪽의 서명. 테스트와 본보기 호출이 쓴다 */
export const signHook = (secret: string, id: string, timestamp: string, body: string): string => `v1,${digest(secret, id, timestamp, body).toString("base64")}`;

export const verifyHook = (secret: string, headers: HookHeaders, body: string, now: Date): HookVerdict =>
{
    const { id, timestamp, signature } = headers;

    if (id === null || id === "" || timestamp === null || !/^\d+$/.test(timestamp) || signature === null || signature === "")
    {
        return "missing";
    }

    if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS)
    {
        return "stale";
    }

    const expected = digest(secret, id, timestamp, body);
    const matches = signature.split(" ").some((item) =>
    {
        const [version, value = ""] = item.split(",");
        const given = Buffer.from(value, "base64");

        return version === "v1" && given.length === expected.length && timingSafeEqual(given, expected);
    });

    return matches ? "ok" : "invalid";
};
