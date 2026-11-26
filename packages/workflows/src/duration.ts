import { LIMITS } from "./limits";

const UNIT_MS = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 } as const;

export type DurationIssue = "bad_duration" | "too_long";

/**
 * `ctx.sleep` 이 받는 시간 글(`"30s"` · `"10m"` · `"2h"` · `"3d"`)을 밀리초로 옮긴다.
 * ⚠ 단위 하나에 양의 정수 하나만 받는다. `"1.5h"` · `"1h30m"` · 숫자만은 받지 않는다. 7일(`LIMITS.waitMs`)을 넘으면 거절한다.
 */
export const parseDuration = (text: string): { readonly ms: number } | { readonly issue: DurationIssue } =>
{
    const match = /^([1-9][0-9]{0,6})([smhd])$/.exec(text);
    if (match === null)
    {
        return { issue: "bad_duration" };
    }

    const ms = Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS];

    return ms > LIMITS.waitMs ? { issue: "too_long" } : { ms };
};
