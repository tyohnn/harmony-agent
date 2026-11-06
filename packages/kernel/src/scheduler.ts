import { rescanListings } from "./app-listings";
import { eachTenant, kernelEnv, type KernelEnv } from "./config";
import { wakeSessions } from "./session-wakes";
import { startScheduler as startClock, tick } from "./wake";

/**
 * 시계. 배포의 일정(`tick`, 앱이 청한 다시 깨우기를 함께)을 깨우고, 에이전트가 예약한 세션의 다시 깨우기(`wakeSessions`)를 보낸다.
 *
 * - 로컬: 창의 `instrumentation.ts` 가 서버 안에서 30초마다 부른다(`startScheduler`).
 * - 배포한 서버(Vercel): 요청이 없으면 함수가 잠들어 시계가 서지 않으므로 Vercel Cron 이 매분 창의 창구(`/api/cron/tick`)를 부르고, 그
 *   창구가 `tickClock` 을 부른다.
 *
 * ⚠ **둘이 함께 불러도 세션은 하나다.** 깨울 때마다 장부가 같은 예약 시각 · 같은 사건 번호의 실행을 한 번만 잡는다
 *    (`docs/decisions/2026-11-05-깨우기는-실행을-먼저-잡고-Standard-Webhooks-로-받는다.md`).
 * ⚠ 사람 없이 도는 길이라 조직마다 시스템으로 부른다(`eachTenant`). 깨울 때마다 프로세스의 설정과 조직의 목록을 새로 읽는다.
 * ⚠ 채널은 시계로 깨우지 않는다(10c-5). 하루 끝 정리를 걷었고, 스레드가 끝났다는 알림은 그 차례가 끝날 때 코디네이터의 채널 세션에 곧바로 간다.
 */
export const startScheduler = (options: { readonly intervalMs?: number } = {}): (() => void) =>
    startClock({
        ...options,
        jobs: [
            () => eachTenant(kernelEnv(), "schedule", async (config) => tick(config)),
            () => eachTenant(kernelEnv(), "schedule", async (config) => wakeSessions(config)),
        ],
    });

/** 시계 한 번에 깨운 수. 이번 부름이 잡은 실행만 센다(다른 쪽이 먼저 잡은 것은 세지 않는다) */
export interface ClockTick
{
    readonly deployments: number;
    readonly woke: number;
    /** 하루 한 번 다시 스캔해 보일 도구를 고친 스토어의 목록 수(7c-4). 깨운 수에는 넣지 않는다 */
    readonly rescanned: number;
    /** 예약한 말을 보낸 세션의 수(2026-11-06). 깨운 수에는 넣지 않는다. 새 실행이 아니라 이어가기다 */
    readonly sessions: number;
}

/** 시계 한 번. 조직마다 배포의 일정을 깨운다 */
export const tickClock = async (env: KernelEnv, now: Date = new Date()): Promise<ClockTick> =>
{
    const deployments = (await eachTenant(env, "schedule", async (config) => (await tick(config, now)).length)).reduce((sum, count) => sum + count, 0);

    const sessions = (await eachTenant(env, "schedule", async (config) => (await wakeSessions(config, now)).length)).reduce((sum, count) => sum + count, 0);

    const rescanned = await rescanListings(env, now).catch((error: unknown) =>
    {
        console.error("[kernel] 스토어의 목록을 다시 스캔하지 못했어요", error instanceof Error ? error.message : error);

        return 0;
    });

    return { deployments, woke: deployments, rescanned, sessions };
};
