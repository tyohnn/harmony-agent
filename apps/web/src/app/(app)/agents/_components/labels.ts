import { upcomingRuns, type AgentConfig, type Schedule } from "@os-playground/agents";
import { EFFORTS } from "@os-playground/session";

import { ago } from "@/lib/format";

/**
 * 에이전트 화면에 서는 글의 모양. Console 처럼 모델은 「claude-opus-5-5 중간 노력」, 시각은 「15시간 전」이다.
 */
export const effortLabel = (effort: string | undefined): string =>
    effort === undefined ? "기본 노력" : `${EFFORTS.find((choice) => choice.key === effort)?.label ?? effort} 노력`;

export const modelLine = (model: AgentConfig["model"]): string => `${model.id} · ${effortLabel(model.effort)}`;

/** 「방금」 · 「15시간 전」 · 「10월 26일」. `now` 가 0 이면(그리기 전) 빈 글이다 */
export const since = (iso: string, now: number): string =>
{
    if (now === 0)
    {
        return "";
    }

    const text = ago(iso, now);

    return /[분간일]$/.test(text) ? `${text} 전` : text;
};

/** 「11월 6일 (금) 오전 9:00」. 시간대를 주면 그 시간대의 벽시계로 적는다. 읽지 못하는 시간대면 이 창의 시간대로 적는다 */
export const wallTime = (iso: string, timezone?: string): string =>
{
    const options: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" };

    try
    {
        return new Intl.DateTimeFormat("ko-KR", { ...options, timeZone: timezone }).format(new Date(iso));
    }
    catch
    {
        return new Intl.DateTimeFormat("ko-KR", options).format(new Date(iso));
    }
};

/** 일정의 다음 실행 시각. `now` 가 0 이면(그리기 전) 셈하지 않는다 */
export const nextRunAt = (schedule: Schedule, now: number): string | undefined =>
    now === 0 ? undefined : upcomingRuns(schedule, new Date(now), 1)[0]?.toISOString();

/** 일정의 다음 실행 시각 `count` 개. `now` 가 0 이면(그리기 전) 셈하지 않는다 */
export const nextRunsAt = (schedule: Schedule, now: number, count: number): ReadonlyArray<string> =>
    now === 0 ? [] : upcomingRuns(schedule, new Date(now), count).map((at) => at.toISOString());
