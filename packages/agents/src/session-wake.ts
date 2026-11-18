import { parseCron, upcomingRuns, validTimezone, type Schedule } from "./cron";

/**
 * 이 세션을 이어가기로 실행하는 예약(2026-11-06, 사람의 결정). 클로드 코드의 `ScheduleWakeup` · `CronCreate` 를 끈 자리다. 그 둘은 실행되는 클로드 코드
 * 프로세스 안의 예약인데, 커널은 턴마다 `query()` 를 새로 열어 `resume` 으로 이으므로 턴 사이에 프로세스가 없다. 그래서 DB 에 적고 시계(`tick`)가
 * 때가 되면 그 세션에 프롬프트를 보낸다.
 *
 * ⚠ **배포된 에이전트의 일정과 다르다.** 배포된 에이전트의 일정은 에이전트 정의대로 새 세션을 열고, 이 예약은 그 세션을 잇는다.
 * ⚠ 한 번(`at`)과 되풀이(`schedule`, 다섯 칸 cron) 둘이다. 되풀이는 클로드 코드처럼 7일 뒤에 저절로 끝난다(`expiresAt`).
 * ⚠ 한 세션에 기다리는 예약은 `SESSION_WAKE_LIMIT` 까지다. 가장 짧게는 1분 뒤다.
 */
export type SessionWakeStatus = "pending" | "fired" | "cancelled" | "expired";

export interface SessionWake
{
    readonly id: string;
    readonly tenantId: string;
    readonly sessionId: string;
    /** 그 세션을 연 배포된 에이전트 */
    readonly instanceId: string;
    /** 실행할 때 세션에 보낼 말 */
    readonly prompt: string;
    /** 다음에 실행할 때 */
    readonly at: string;
    /** 되풀이면 그 일정 */
    readonly schedule?: Schedule;
    readonly status: SessionWakeStatus;
    /** 지금까지 실행한 수 */
    readonly fired: number;
    readonly createdAt: string;
    /** 되풀이가 저절로 끝나는 때 */
    readonly expiresAt?: string;
    readonly settledAt?: string;
}

export type NewSessionWake = Pick<SessionWake, "id" | "sessionId" | "instanceId" | "prompt" | "at" | "createdAt"> & Partial<Pick<SessionWake, "schedule" | "expiresAt">>;

export const SESSION_WAKE_LIMIT = 20;

export const WAKE_PROMPT_LIMIT = 2_000;

/** 되풀이가 사는 날 */
export const RECURRING_DAYS = 7;

const MINUTE_MS = 60_000;

/** 가장 짧은 · 가장 긴 한 번 예약(분) */
export const DELAY_RANGE = { min: 1, max: 60 * 24 * RECURRING_DAYS } as const;

export type WakePlan =
    | { readonly ok: true; readonly at: string; readonly schedule?: Schedule; readonly expiresAt?: string }
    | { readonly ok: false; readonly reason: "no_time" | "both" | "too_soon" | "too_late" | "bad_cron" | "bad_timezone" | "no_run" };

/**
 * 예약의 첫 때를 정한다. 몇 분 뒤(`delayMinutes`)이거나 되풀이 일정(`cron`) 가운데 하나만 받는다.
 */
export const planWake = (request: { readonly delayMinutes?: number; readonly cron?: string; readonly timezone?: string }, now: Date): WakePlan =>
{
    if (request.delayMinutes === undefined && request.cron === undefined)
    {
        return { ok: false, reason: "no_time" };
    }

    if (request.delayMinutes !== undefined && request.cron !== undefined)
    {
        return { ok: false, reason: "both" };
    }

    if (request.delayMinutes !== undefined)
    {
        if (request.delayMinutes < DELAY_RANGE.min)
        {
            return { ok: false, reason: "too_soon" };
        }

        if (request.delayMinutes > DELAY_RANGE.max)
        {
            return { ok: false, reason: "too_late" };
        }

        // ⚠ 분의 경계로 올린다. 바깥 시계(Vercel Schedules)는 분 단위로 실행하므로 초가 남으면 그 분에 깨어도 아직 때가 아니다
        return { ok: true, at: new Date(Math.ceil((now.getTime() + Math.round(request.delayMinutes) * MINUTE_MS) / MINUTE_MS) * MINUTE_MS).toISOString() };
    }

    const schedule: Schedule = { expression: (request.cron ?? "").trim(), timezone: request.timezone?.trim() || "UTC" };

    if (parseCron(schedule.expression) === undefined)
    {
        return { ok: false, reason: "bad_cron" };
    }

    if (!validTimezone(schedule.timezone))
    {
        return { ok: false, reason: "bad_timezone" };
    }

    const expiresAt = new Date(now.getTime() + RECURRING_DAYS * 24 * 60 * MINUTE_MS);
    const first = upcomingRuns(schedule, now, 1)[0];

    return first === undefined || first.getTime() > expiresAt.getTime()
        ? { ok: false, reason: "no_run" }
        : { ok: true, at: first.toISOString(), schedule, expiresAt: expiresAt.toISOString() };
};

/**
 * 실행한 뒤의 다음 때. 한 번이면 없고, 되풀이면 실행한 때 다음의 실행이되 끝나는 때를 넘으면 없다.
 */
export const nextWakeAt = (wake: Pick<SessionWake, "schedule" | "expiresAt">, firedAt: Date): string | undefined =>
{
    if (wake.schedule === undefined)
    {
        return undefined;
    }

    const next = upcomingRuns(wake.schedule, firedAt, 1)[0];

    return next === undefined || (wake.expiresAt !== undefined && next.getTime() > Date.parse(wake.expiresAt)) ? undefined : next.toISOString();
};
