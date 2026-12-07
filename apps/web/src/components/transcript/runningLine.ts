import type { Activity } from "@os-playground/session";

import { elapsed, tokens } from "@/lib/format";

/**
 * 실행 중 표시의 한 줄. 실물 앱의 화면 사진(2026-11-05)을 따른다.
 *
 * - 도구가 실행될 때: 「Showing the deployment's memory files 32분 23초 ▸」 · 「실행 중 명령어 31분 58초」
 * - 생각할 때: 「32분 48초 · 19.5k 토큰 · 생각 중」
 *
 * ⚠ 도구의 설명은 길면 말줄임으로 자르고 걸린 시간은 자르지 않는다. 그래서 도구의 줄은 설명과 시간을 따로 돌려준다.
 * ⚠ 토큰은 아직 0 이면 적지 않는다. 턴이 막 시작해 모델이 아무것도 쓰지 않았을 때다.
 */
export type RunningLine =
    | { readonly kind: "tool"; readonly label: string; readonly time: string; readonly more: boolean }
    | { readonly kind: "status"; readonly text: string };

export const runningLine = (activity: Activity, ms: number, turnTokens: number): RunningLine =>
{
    if (activity.kind === "tool")
    {
        return { kind: "tool", label: activity.label, time: elapsed(ms), more: activity.more };
    }

    const counted = turnTokens > 0 ? [`${tokens(turnTokens)} 토큰`] : []; // ux-writing: 실물 앱의 화면 사진(2026-11-05)이 「19.5k 토큰」으로 적는다

    return { kind: "status", text: [elapsed(ms), ...counted, activity.label].join(" · ") };
};
