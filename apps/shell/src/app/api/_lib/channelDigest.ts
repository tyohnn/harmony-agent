import { createHash } from "node:crypto";

/**
 * 채널 화면이 그린 값의 지문. 채널의 본문 창구와 그 채널 공간의 파일 창구가 돌려준 몸(상태 번호와 본문)을 그대로 이어 해시한다.
 *
 * ⚠ 화면이 그린 값과 같은 창구의 답으로 짓는다. 그래서 지문이 같으면 다시 그려도 화면이 같고, 다르면 무엇이든 바뀐 것이다.
 *    바뀐 위치를 선택하지 않는다(스레드의 상태 · 새 메시지 · 새 파일 · 구성원의 처지가 모두 한 지문에 든다).
 */
export interface RouteBody
{
    readonly status: number;
    readonly text: string;
}

export const channelDigest = (bodies: ReadonlyArray<RouteBody>): string =>
{
    const hash = createHash("sha256");

    for (const body of bodies)
    {
        hash.update(`${body.status}\u0000${body.text}\u0000`);
    }

    return hash.digest("base64url").slice(0, 22);
};

/**
 * 「바뀌었다」 신호의 규칙. 화면에 마지막으로 알린 지문(처음에는 화면이 그린 지문)과 지금 지문이 다를 때만 지금 지문을 보낸다.
 * 같으면 `undefined` 라 보내지 않는다.
 */
export const nextSignal = (last: string, digest: string): string | undefined => (digest === last ? undefined : digest);

/**
 * 「바뀌었음」 알림을 받고 지문을 다시 지을 때까지 기다릴 시간(ms). 마지막으로 지은 때에서 `gap` 이 지나야 다시 짓는다.
 * 알림이 몰려도 지문은 `gap` 에 한 번만 짓는다.
 */
export const checkDelay = (lastCheckedAt: number, now: number, gap: number): number => Math.max(0, lastCheckedAt + gap - now);
