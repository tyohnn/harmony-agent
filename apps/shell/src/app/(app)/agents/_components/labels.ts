import { upcomingRuns, type AgentConfig, type RunTrigger, type Schedule } from "@os-playground/agents";
import { EFFORTS } from "@os-playground/session";

import { roleDayLabel } from "@/lib/channel";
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

const TRIGGERS: Readonly<Record<RunTrigger, string>> = { schedule: "일정", webhook: "웹훅", manual: "수동" };

/**
 * 채널의 하루 끝 정리가 코디네이터의 채널 세션을 깨운 실행의 사건 번호(`channel/<채널>/daily/<날짜>`). 채널의 열쇠가 `team:` · `project:` 로
 * 시작해 채널의 종류를 함께 읽는다.
 */
const CHANNEL_DAY = /^channel\/(team|project):[^/]+\/daily\//;

/**
 * 실행을 깨운 것. 「일정」 · 「웹훅」 · 「수동」, 앱 이벤트가 깨웠으면 「앱 이벤트 · 할 일 카드 · card.added」, 앱이 청한 깨우기면
 * 「앱이 청한 깨우기 · 할 일 카드」, 채널의 하루 끝 정리가 코디네이터의 채널 세션을 깨웠으면 채널 머리의 단추와 같은 「팀장의 하루」
 * (프로젝트 채널은 「진행 담당의 하루」)다.
 *
 * ⚠ 스레드가 끝날 때마다 코디네이터를 깨우던 길(`channel/<채널>/thread/…`)은 10c-4 에서 걷었다. 그 옛 실행은 웹훅으로 읽는다.
 */
export const triggerLabel = (
    trigger: RunTrigger,
    source?: { readonly type: "app_event"; readonly appName: string; readonly event: string } | { readonly type: "app_schedule"; readonly appName: string },
    eventId?: string,
): string =>
{
    const day = eventId === undefined ? undefined : CHANNEL_DAY.exec(eventId)?.[1];

    switch (source?.type)
    {
        case undefined:
            return day === "team" || day === "project" ? roleDayLabel(day) : TRIGGERS[trigger];
        case "app_event":
            return `앱 이벤트 · ${source.appName} · ${source.event}`;
        case "app_schedule":
            return `앱이 청한 깨우기 · ${source.appName}`;
    }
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
