import { type KernelEnv, systemKernel } from "./config";
import { wakeSessions } from "./session-wakes";
import { whenIdle } from "./idle";
import { tickProjectTriggers } from "./project-triggers";
import { tick } from "./wake";

/**
 * 한 조직의 시계 한 번(2026-11-06): 프로젝트의 스케줄러(`tickProjectTriggers`) · 앱이 청한 재실행(`tick`)과 세션의 재실행(`wakeSessions`)을 처리하고, 띄운 턴이 모두 끝날 때까지 기다린다.
 *
 * 배포한 서버에서는 시계의 창구(`/api/cron/tick`)가 조직마다 큐에 한 건만 내고 곧바로 끝나며(`KERNEL_DISPATCH=queue`), 큐 소비 함수
 * (`/api/queues/clock-tick`)가 이것을 호출한다. `sendMessage` · 일정의 실행은 턴을 띄워 두고 돌아오므로, 기다리지 않으면 함수가 턴 도중에 멈춘다.
 *
 * ⚠ 같은 조직이 두 번 와도 세션은 하나다. DB 가 같은 재실행 · 같은 때의 실행을 한 번만 잡는다(`tick` 의 `settleAppWake` · `tickProjectTriggers` · `advanceSessionWake`).
 */
export const runTenantClock = async (tenantId: string, env: KernelEnv, now: Date = new Date()): Promise<{ readonly deployments: number; readonly sessions: number } | undefined> =>
{
    if (!(await env.store.listTenants()).some((tenant) => tenant.id === tenantId))
    {
        return undefined;
    }

    const config = systemKernel(tenantId, "schedule", env);
    const runs = await tick(config, now);
    const fired = await tickProjectTriggers(config, now);
    const wakes = await wakeSessions(config, now);

    await Promise.all([...runs.flatMap((run) => ("sessionId" in run ? [run.sessionId] : [])), ...fired.map((each) => each.sessionId), ...wakes.map((wake) => wake.sessionId)].map((id) => whenIdle(id)));

    return { deployments: runs.length + fired.length, sessions: wakes.length };
};
