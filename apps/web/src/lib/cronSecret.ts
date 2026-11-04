import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

/**
 * cron 을 부른 쪽이 Vercel 인가를 답한다.
 *
 * Vercel 은 cron 을 부를 때 `Authorization: Bearer <CRON_SECRET>` 을 싣는다. 그 값을 아는 쪽만 작업을 돌리게 한다.
 * 주소는 `vercel.json` 에 적혀 있어 누구나 알 수 있으므로 비밀이 유일한 문이다.
 *
 * ⚠ **비밀이 없으면 문이 닫힌다.** 빈 헤더가 빈 비밀과 맞아떨어지면 설정하지 않은 배포에서 아무나 작업을 부르게 된다.
 * ⚠ **길이를 새지 않게 비교한다.** 둘을 먼저 해시해 길이를 같게 만든 뒤 `timingSafeEqual` 에 넣는다.
 * ⚠ **cron 의 창구는 모두 이 함수 하나를 지난다.** 창구마다 비교를 따로 적으면 한 곳이 `===` 로 되돌아가는 날이 온다.
 */
const SECRET_ENV = "CRON_SECRET";

const BEARER = /^Bearer (.+)$/;

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

/** 받은 `Authorization` 헤더가 정한 비밀을 실었는가 */
export const cronSecretMatches = (authorization: string | null, expected: string | undefined): boolean =>
{
    const presented = authorization === null ? null : BEARER.exec(authorization)?.[1] ?? null;

    if (expected === undefined || expected === "" || presented === null || presented === "")
    {
        return false;
    }

    return timingSafeEqual(digest(presented), digest(expected));
};

/** 이 배포에 정해진 비밀. 없으면 문이 닫힌다 */
export const configuredCronSecret = (): string | undefined => process.env[SECRET_ENV];

/** 요청이 이 배포의 비밀을 실었는가 */
export const isCronRequest = (request: Request): boolean =>
    cronSecretMatches(request.headers.get("authorization"), configuredCronSecret());
