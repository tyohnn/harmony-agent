import { SchedulesApiError, SchedulesClient, type CreateScheduleParams, type ScheduleIdentifier } from "@vercel/schedules";

import type { SessionWake } from "@os-playground/agents";

/**
 * 세션의 재실행을 거는 시계(2026-11-06, 사람의 결정). DB 의 `session_wake` 가 정본이고, 시계는 「그 때에 이 예약 하나를 처리하라」고 알려 주는
 * 바깥 것이다.
 *
 * - `tick`(기본): 아무것도 걸지 않는다. 시계 한 번(`scheduler.ts`)이 때가 온 예약을 DB 에서 훑는다. 로컬은 30초, 배포한 서버는 매분 Vercel Cron 이다.
 * - `vercel`: 예약마다 Vercel Schedules 의 동적 예약을 건다(한 번이면 `single`, 되풀이면 `cron` · 시간대). 때가 되면 Vercel 이 큐 토픽
 *   (`SESSION_WAKE_TOPIC`)에 내고, 큐가 셸의 소비 함수(`/api/queues/session-wake`)를 호출해 그 예약 하나만 처리한다(`fireScheduledWake`). DB 를
 *   훑지 않는다. `KERNEL_WAKE_CLOCK=vercel` 이면 선택한다.
 *
 * ⚠ **이름은 예약 번호이고 이름공간은 조직이다**(`wake-<번호>` · `tenant-<번호>`). 다시 걸면 `schedule_already_exists` 라 한 번만 선다.
 * ⚠ 거두기는 없는 예약도 조용히 넘긴다. 이미 지나간 한 번 예약 · 삭제한 예약을 다시 삭제해도 실패로 보지 않는다.
 * ⚠ 걸기에 실패하면 그 예약은 시계 한 번의 안전망(`SAFETY_NET_MS`)이 늦게라도 처리한다. 잃지 않는다.
 */
export interface WakeClock
{
    readonly kind: "tick" | "vercel";
    readonly arm: (wake: SessionWake) => Promise<void>;
    readonly disarm: (wake: Pick<SessionWake, "id" | "tenantId">) => Promise<void>;
}

export const SESSION_WAKE_TOPIC = "session-wake";

/** Vercel 의 예약이 담아 보내는 값. 소비 함수가 이것으로 예약 하나를 찾는다 */
export interface WakePayload
{
    readonly tenantId: string;
    readonly wakeId: string;
}

export const tickWakeClock: WakeClock = { kind: "tick", arm: async () => undefined, disarm: async () => undefined };

/** Vercel Schedules 의 SDK 가운데 시계가 쓰는 것 */
export type SchedulesApi = Pick<SchedulesClient, "create" | "delete">;

const identifier = (wake: Pick<SessionWake, "id" | "tenantId">): Required<ScheduleIdentifier> => ({ name: `wake-${wake.id}`, namespace: `tenant-${wake.tenantId}` });

/** DB 의 때(ISO)를 Vercel 의 한 번 예약 칸(`YYYY-MM-DDTHH:mm`, UTC)으로 옮긴다 */
const minuteOf = (at: string): string => new Date(at).toISOString().slice(0, 16);

export const scheduleOf = (wake: SessionWake): CreateScheduleParams => ({
    ...identifier(wake),
    expression: wake.schedule === undefined ? { type: "single", at: minuteOf(wake.at) } : { type: "cron", cron: wake.schedule.expression },
    timezone: wake.schedule?.timezone ?? "UTC",
    target: { topic: SESSION_WAKE_TOPIC },
    payload: { tenantId: wake.tenantId, wakeId: wake.id } satisfies WakePayload,
});

export const vercelWakeClock = (api: SchedulesApi): WakeClock => ({
    kind: "vercel",
    arm: async (wake) =>
    {
        try
        {
            await api.create(scheduleOf(wake));
        }
        catch (error)
        {
            if (!(error instanceof SchedulesApiError && error.code === "schedule_already_exists"))
            {
                throw error;
            }
        }
    },
    disarm: async (wake) =>
    {
        try
        {
            await api.delete(identifier(wake));
        }
        catch (error)
        {
            // ⚠ 없는 예약 · 이미 보낸 한 번 예약은 거둔 것으로 본다
            if (!(error instanceof SchedulesApiError && (error.code === "not_found" || error.code === "schedule_single_at_passed")))
            {
                throw error;
            }
        }
    },
});

let chosen: WakeClock | undefined;

/** 이 프로세스의 시계. 처음 호출할 때 환경으로 선택한다 */
export const wakeClock = (env: NodeJS.ProcessEnv = process.env): WakeClock =>
{
    chosen ??= env.KERNEL_WAKE_CLOCK === "vercel" ? vercelWakeClock(new SchedulesClient()) : tickWakeClock;

    return chosen;
};

/** 시계 한 번이 바깥 시계가 놓친 예약을 대신 처리하기까지 기다리는 시간. 바깥 시계의 지터(1분)와 큐의 다시 보내기를 넉넉히 넘긴다 */
export const SAFETY_NET_MS = 10 * 60_000;
