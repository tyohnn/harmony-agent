import type { Envelope } from "./envelope.ts";

/**
 * 하루 동안 dead 가 된 봉투를 종류별로 세어 운영에 알리는 글 (2026-10-30).
 *
 * dead 는 발송기가 그만둔 봉투라 사람이 보지 않으면 아무도 다시 보내지 않는다. 그래서 하루 한 번 센다.
 *
 * ⚠ **받는 사람과 본문을 싣지 않는다.** 이 글은 운영 채널로 가고 그 채널은 봉투의 받는 쪽보다 넓다. 종류와
 *    수와 마지막 오류 한 줄만 싣고, 오류 문구에 섞여 오는 메일 주소는 가린다.
 */
export interface DeadLine
{
    readonly kind: string;
    readonly count: number;
    /** 그 종류에서 가장 늦게 dead 가 된 봉투의 오류. 주소는 가렸다 */
    readonly lastError: string | null;
}

export interface DeadDigest
{
    readonly total: number;
    readonly lines: ReadonlyArray<DeadLine>;
}

/** 오류 문구 한 줄의 가장 긴 길이. 받는 쪽이 본문을 되돌려 주는 오류도 있어 자른다 */
const ERROR_MAX = 160;

const EMAIL = /[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[^\s@<>"'(),;:]+/g;

/** 주소 뒤의 쿼리. 서명된 링크의 토큰이 여기에 실린다 */
const QUERY = /(https?:\/\/[^\s?#]+)\?[^\s#]*/g;

/** 아홉 자리 넘는 숫자 줄. 전화번호와 계좌번호다. 사이에 낀 하이픈과 공백도 함께 본다 */
const LONG_DIGITS = /\+?\d[\d\s-]{7,}\d/g;

/** 오류 문구에서 받는 쪽을 가리킬 수 있는 것을 가리고 한 줄로 접는다 */
export const redactError = (error: string): string =>
{
    const oneLine = error
        .replace(EMAIL, "(주소)")
        .replace(QUERY, "$1?(가림)")
        .replace(LONG_DIGITS, "(번호)")
        .replace(/\s+/g, " ")
        .trim();

    return oneLine.length > ERROR_MAX ? `${oneLine.slice(0, ERROR_MAX)}…` : oneLine;
};

/** dead 가 하나도 없으면 `null` 이다. 그날은 글을 보내지 않는다 */
export const deadDigest = (
    envelopes: ReadonlyArray<Pick<Envelope, "kind" | "status" | "lastError" | "settledAt">>,
): DeadDigest | null =>
{
    const dead = envelopes.filter((one) => one.status === "dead");

    if (dead.length === 0)
    {
        return null;
    }

    const byKind = new Map<string, { count: number; lastAt: string; lastError: string | null }>();

    for (const one of dead)
    {
        const at = one.settledAt ?? "";
        const seen = byKind.get(one.kind);

        if (seen === undefined)
        {
            byKind.set(one.kind, { count: 1, lastAt: at, lastError: one.lastError });
        }
        else
        {
            seen.count += 1;

            if (at >= seen.lastAt)
            {
                seen.lastAt = at;
                seen.lastError = one.lastError;
            }
        }
    }

    const lines = [...byKind.entries()]
        .map(([kind, seen]): DeadLine => ({
            kind,
            count: seen.count,
            lastError: seen.lastError === null ? null : redactError(seen.lastError),
        }))
        .sort((left, right) => right.count - left.count || left.kind.localeCompare(right.kind));

    return { total: dead.length, lines };
};

/**
 * 슬랙 mrkdwn 의 제어 문자를 막는다. 오류 문구는 받는 쪽이 돌려준 값이라 `<!channel>` 같은 것이 섞여 올 수 있다.
 * 백틱은 감싼 코드 칸을 깨지 않게 바꾼다.
 */
const escapeMrkdwn = (text: string): string =>
    text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("`", "'");

/**
 * 슬랙에 보낼 글. 종류는 운영이 부르는 이름으로 적고, 이름이 없는 종류만 코드의 값을 그대로 적는다. 오류는
 * 이스케이프해 백틱으로 감싼다.
 *
 * ⚠ **종류의 이름은 부르는 앱이 넘긴다.** 이 패키지는 도메인을 모른다.
 */
export const deadDigestText = (digest: DeadDigest, labels: Readonly<Record<string, string>> = {}): string =>
    [
        `*지난 24시간 동안 보내지 못한 알림이 ${digest.total}건 있어요*`,
        ...digest.lines.flatMap((line) => [
            `• ${labels[line.kind] ?? line.kind} ${line.count}건`,
            ...(line.lastError === null ? [] : [`    마지막 오류: \`${escapeMrkdwn(line.lastError)}\``]),
        ]),
    ].join("\n");

const DAY_MS = 24 * 60 * 60 * 1000;

/** 하루 요약이 세는 창의 시작. 이 때 뒤에 dead 가 된 봉투를 센다 */
export const digestSince = (now: string): string => new Date(Date.parse(now) - DAY_MS).toISOString();
