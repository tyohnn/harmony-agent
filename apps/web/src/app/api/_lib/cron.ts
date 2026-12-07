import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Vercel Cron 이 호출하는 창구의 문. Vercel 은 프로젝트의 환경 변수 `CRON_SECRET` 을 `Authorization: Bearer <비밀>` 머리로 실어 보낸다
 * (`docs/findings.md` 「10c: 배포한 서버의 시계」).
 *
 * ⚠ **비밀이 서버에 없거나 비었으면 늘 거절한다.** 비밀 없이 열어 두면 누구나 매분 고용한 에이전트를 실행할 수 있다.
 * ⚠ 견주기는 시간이 일정하다. 두 글을 SHA-256 으로 같은 길이로 만든 뒤 `timingSafeEqual` 로 견줘, 맞은 글자 수도 길이도 시간으로 새지 않는다.
 */
const digest = (text: string): Buffer => createHash("sha256").update(text, "utf8").digest();

export const cronAuthorized = (header: string | null, secret: string | undefined): boolean =>
{
    if (secret === undefined || secret.trim() === "")
    {
        return false;
    }

    return timingSafeEqual(digest(header ?? ""), digest(`Bearer ${secret}`));
};
