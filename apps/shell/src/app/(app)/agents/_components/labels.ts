import { upcomingRuns, type AgentConfig, type RunTrigger, type Schedule } from "@os-playground/agents";
import { EFFORTS } from "@os-playground/session";

import { ago } from "@/lib/format";

/**
 * 에이전트 화면에 서는 문구의 모양. Console 처럼 모델은 「claude-opus-5-5 중간 노력」, 시각은 「15시간 전」이다.
 */
export const effortLabel = (effort: string | undefined): string =>
    effort === undefined ? "기본 노력" : `${EFFORTS.find((choice) => choice.key === effort)?.label ?? effort} 노력`;

export const modelLine = (model: AgentConfig["model"]): string => `${model.id} · ${effortLabel(model.effort)}`;

/** 「방금」 · 「15시간 전」 · 「10월 26일」. `now` 가 0 이면(그리기 전) 빈 문자열이다 */
export const since = (iso: string, now: number): string =>
{
    if (now === 0)
    {
        return "";
    }

    const text = ago(iso, now);

    return /[분간일]$/.test(text) ? `${text} 전` : text;
};

const TRIGGERS: Readonly<Record<RunTrigger, string>> = { schedule: "일정", webhook: "웹훅", manual: "수동" };

/**
 * 실행을 실행 계기. 「일정」 · 「웹훅」 · 「수동」, 앱 이벤트가 실행했으면 「앱 이벤트 · 할 일 카드」, 앱이 요청한 실행면
 * 「앱이 요청한 실행 · 할 일 카드」다. 이벤트의 이름(`card.added`)은 사람이 읽을 말이 아니라 배지에 세우지 않는다.
 *
 * ⚠ 코디네이터의 채널 세션은 실행으로 실행하지 않는다(10c-5). 스레드가 끝났다는 알림이 그 세션에 곧바로 가고, 하루 끝 정리(`channel/<채널>/daily/…`)와
 *    스레드마다 실행하던 경로(`channel/<채널>/thread/…`)는 없앴다. 그 옛 실행은 웹훅으로 읽는다.
 */
export const triggerLabel = (
    trigger: RunTrigger,
    source?: { readonly type: "app_event"; readonly appName: string; readonly event: string } | { readonly type: "app_schedule"; readonly appName: string },
    eventId?: string,
): string =>
{
    switch (source?.type)
    {
        case undefined:
            return TRIGGERS[trigger];
        case "app_event":
            return `앱 이벤트 · ${source.appName}`;
        case "app_schedule":
            return `앱이 요청한 실행 · ${source.appName}`;
    }
};

/** 「11월 6일 (금) 오전 9:00」. 시간대를 주면 그 시간대의 벽시계로 적는다. 읽지 못하는 시간대면 이 브라우저의 시간대로 적는다 */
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
