import { rescanListings } from "./app-listings";
import { anthropicCompiler } from "./compiler-anthropic";
import { eachTenant, kernelEnv, type KernelEnv } from "./config";
import { compileMemories } from "./memory-compile";
import { tickProjectTriggers } from "./project-triggers";
import { tickProjectWorkflows } from "./workflow/triggers";
import type { Compiler } from "./memory-compiler";
import { anthropicSkillReviewer } from "./skill-reviewer-anthropic";
import { reviewSkills, type SkillReviewer } from "./skill-reviews";
import { wakeSessions } from "./session-wakes";
import { deliverThreadNotes, pruneLog } from "./thread-notes";
import { watchTasks } from "./task-watch";
import { startScheduler as startClock, tick } from "./wake";
import { errorText } from "./failure";

/**
 * 시계. 프로젝트의 스케줄러(`tickProjectTriggers`, 2026-11-18)과 앱이 청한 재실행(`tick`)을 실행하고, 에이전트가 예약한 세션의 재실행(`wakeSessions`)을 보낸다.
 *
 * - 로컬: 창의 `instrumentation.ts` 가 서버 안에서 30초마다 호출한다(`startScheduler`).
 * - 배포한 서버(Vercel): 요청이 없으면 함수가 잠들어 시계가 서지 않으므로 Vercel Cron 이 매분 창의 창구(`/api/cron/tick`)를 호출하고, 그
 *   창구가 `tickClock` 을 호출한다.
 *
 * ⚠ **둘이 함께 호출해도 세션은 하나다.** 실행할 때마다 DB 가 같은 예약 시각 · 같은 이벤트 번호의 실행을 한 번만 잡는다
 *    (`docs/decisions/2026-11-05-실행하기는-실행-기록을-먼저-잡고-Standard-Webhooks-로-받는다.md`).
 * ⚠ 사람 없이 실행되는 길이라 조직마다 시스템으로 호출한다(`eachTenant`). 실행할 때마다 프로세스의 설정과 조직의 목록을 새로 읽는다.
 * ⚠ 채널은 시계로 실행하지 않는다(10c-5). 하루 끝 정리를 걷었고, 스레드가 끝났다는 알림은 그 턴이 끝날 때 코디네이터의 채널 세션에 곧바로 간다.
 *    다만 넘기기 전에 프로세스가 멈췄으면 시계가 조직의 로그를 저장된 커서 뒤부터 읽어 이어 넘기고(`deliverThreadNotes`, 2026-11-19), 보관 기한(7일)이 지난 로그를 지운다(`pruneLog`).
 *    작업 감시자(`watchTasks`, 2026-11-23)도 같이 저장된 커서 뒤부터 이어 넘긴다.
 * ⚠ **메모리의 날것을 정리한다**(2026-11-06, `memory-compile.ts`). 실물 모드이고 키가 있을 때만 실행된다. 녹화 재생 · 테스트는 모델을 호출하지 않는다.
 * ⚠ **스킬 버전을 점검한다**(2026-11-07, `skill-reviews.ts`). 정리기와 같이 실물 모드이고 키가 있을 때만 실행된다.
 */
export const startScheduler = (options: { readonly intervalMs?: number } = {}): (() => void) =>
    startClock({
        ...options,
        jobs: [
            () => eachTenant(kernelEnv(), "schedule", async (config) => tick(config)),
            () => eachTenant(kernelEnv(), "schedule", async (config) => tickProjectTriggers(config)),
            () => eachTenant(kernelEnv(), "schedule", async (config) => tickProjectWorkflows(config)),
            () => eachTenant(kernelEnv(), "schedule", async (config) => wakeSessions(config)),
            () => eachTenant(kernelEnv(), "channel", async (config) => deliverThreadNotes(config)),
            () => eachTenant(kernelEnv(), "channel", async (config) => watchTasks(config)),
            async () => pruneLog(kernelEnv(), new Date()),
            async () => compileAll(kernelEnv()),
            async () => reviewAll(kernelEnv()),
        ],
    });

/** 시계 한 번에 실행한 수. 이번 부름이 잡은 실행만 센다(다른 쪽이 먼저 잡은 것은 세지 않는다) */
export interface ClockTick
{
    readonly deployments: number;
    readonly woke: number;
    /** 하루 한 번 다시 스캔해 보일 도구를 고친 스토어의 목록 수(7c-4). 실행한 수에는 넣지 않는다 */
    readonly rescanned: number;
    /** 예약한 말을 보낸 세션의 수(2026-11-06). 실행한 수에는 넣지 않는다. 새 실행이 아니라 이어가기다 */
    readonly sessions: number;
    /** 정리한 메모리의 날것 수(2026-11-06). 실물 모드가 아니면 0 이다 */
    readonly compiled: number;
    /** 점검한 스킬 버전의 수(2026-11-07). 실물 모드가 아니면 0 이다 */
    readonly reviewed: number;
    /** 큐에 낸 조직의 수(`dispatch` 를 주었을 때). 이때 `deployments` · `sessions` · `notes` 는 큐 소비 함수가 처리하므로 0 이다 */
    readonly queued: number;
    /** 저장된 커서 뒤에서 이어 넘긴 끝난 스레드의 알림 수(2026-11-19). 빠른 길이 이미 넘긴 것은 세지 않는다 */
    readonly notes: number;
    /** 보관 기한(7일)이 지나 지운 로그 이벤트의 수(2026-11-19) */
    readonly pruned: number;
    /** 저장된 커서 뒤에서 작업 감시자가 이어 한 일(맡기기 · 보고 · 담당 해제)의 수(2026-11-23). 빠른 길이 이미 한 것은 세지 않는다 */
    readonly tasks: number;
}

/** 실물 모드의 정리기. 녹화 재생이거나 키가 없으면 없다 */
const compilerOf = (env: KernelEnv): Compiler | undefined => (env.mode === "real" ? anthropicCompiler(env) : undefined);

/** 실물 모드의 스킬 리뷰어. 녹화 재생이거나 키가 없으면 없다 */
const reviewerOf = (env: KernelEnv): SkillReviewer | undefined => (env.mode === "real" ? anthropicSkillReviewer(env) : undefined);

/** 조직마다 점검을 기다리는 스킬 버전을 점검한다. 점검한 수를 돌려준다. 실패해도 시계는 그대로 간다 */
export const reviewAll = async (env: KernelEnv, now: Date = new Date(), reviewer: SkillReviewer | undefined = reviewerOf(env)): Promise<number> =>
{
    if (reviewer === undefined)
    {
        return 0;
    }

    return (await eachTenant(env, "schedule", async (config) => reviewSkills(config, reviewer, now).catch((error: unknown) =>
    {
        console.error("[kernel] 스킬 버전을 점검하지 못했어요", error instanceof Error ? error.message : error);

        return 0;
    }))).reduce((sum, count) => sum + count, 0);
};

/** 조직마다 기다리는 메모리의 날것을 정리한다. 정리한 수를 돌려준다. 실패해도 시계는 그대로 간다 */
export const compileAll = async (env: KernelEnv, now: Date = new Date(), compiler: Compiler | undefined = compilerOf(env)): Promise<number> =>
{
    if (compiler === undefined)
    {
        return 0;
    }

    return (await eachTenant(env, "memory", async (config) => compileMemories(config, compiler, now).catch((error: unknown) =>
    {
        console.error("[kernel] 메모리를 정리하지 못했어요", errorText(error));

        return 0;
    }))).reduce((sum, count) => sum + count, 0);
};

/**
 * 시계 한 번. 조직마다 고용한 에이전트의 일정과 세션의 재실행을 처리한다.
 *
 * `dispatch` 를 주면(배포한 서버, `KERNEL_DISPATCH=queue`) 조직마다 처리를 맡기기만 하고 곧바로 끝난다. 맡은 쪽이 `runTenantClock` 으로 처리하고
 * 띄운 턴이 끝날 때까지 기다린다. 이 함수는 나누기만 한다.
 */
export const tickClock = async (env: KernelEnv, now: Date = new Date(), dispatch?: (tenantId: string) => Promise<void>): Promise<ClockTick> =>
{
    let deployments = 0;
    let sessions = 0;
    let queued = 0;
    let notes = 0;
    let tasks = 0;

    if (dispatch === undefined)
    {
        deployments = (await eachTenant(env, "schedule", async (config) => (await tick(config, now)).length + (await tickProjectTriggers(config, now)).length + (await tickProjectWorkflows(config, now)).length)).reduce((sum, count) => sum + count, 0);
        sessions = (await eachTenant(env, "schedule", async (config) => (await wakeSessions(config, now)).length)).reduce((sum, count) => sum + count, 0);
        notes = (await eachTenant(env, "channel", async (config) => (await deliverThreadNotes(config)).length)).reduce((sum, count) => sum + count, 0);
        tasks = (await eachTenant(env, "channel", async (config) => (await watchTasks(config)).length)).reduce((sum, count) => sum + count, 0);
    }
    else
    {
        queued = (await eachTenant(env, "schedule", async (config) =>
        {
            await dispatch(config.tenantId);

            return 1;
        })).reduce((sum, count) => sum + count, 0);
    }

    const rescanned = await rescanListings(env, now).catch((error: unknown) =>
    {
        console.error("[kernel] 스토어의 목록을 다시 스캔하지 못했어요", errorText(error));

        return 0;
    });

    const pruned = await pruneLog(env, now).catch((error: unknown) =>
    {
        console.error("[kernel] 보관 기한이 지난 로그를 지우지 못했어요", errorText(error));

        return 0;
    });
    const compiled = await compileAll(env, now);
    const reviewed = await reviewAll(env, now);

    return { deployments, woke: deployments, rescanned, sessions, compiled, reviewed, queued, notes, pruned, tasks };
};
