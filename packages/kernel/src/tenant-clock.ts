import { type KernelEnv, systemKernel } from "./config";
import { wakeSessions } from "./session-wakes";
import { whenIdle } from "./turns";
import { tick } from "./wake";

/**
 * 한 조직의 시계 한 번(2026-11-06): 배포의 일정(`tick`)과 세션의 다시 깨우기(`wakeSessions`)를 처리하고, 띄운 차례가 모두 끝날 때까지 기다린다.
 *
 * 배포한 서버에서는 시계의 창구(`/api/cron/tick`)가 조직마다 큐에 한 건만 내고 곧바로 끝나며(`KERNEL_DISPATCH=queue`), 큐 소비 함수
 * (`/api/queues/clock-tick`)가 이것을 부른다. `sendMessage` · 일정의 실행은 차례를 띄워 두고 돌아오므로, 기다리지 않으면 함수가 차례 도중에 멈춘다.
 *
 * ⚠ 같은 조직이 두 번 와도 세션은 하나다. 깨울 때마다 장부가 같은 때 · 같은 사건의 실행을 한 번만 잡는다(`tick` · `advanceSessionWake`).
 */
export const runTenantClock = async (tenantId: string, env: KernelEnv, now: Date = new Date()): Promise<{ readonly deployments: number; readonly sessions: number } | undefined> =>
{
    if (!(await env.store.listTenants()).some((tenant) => tenant.id === tenantId))
    {
        return undefined;
    }

    const config = systemKernel(tenantId, "schedule", env);
    const runs = await tick(config, now);
    const wakes = await wakeSessions(config, now);

    await Promise.all([...runs.flatMap((run) => (run.sessionId === undefined ? [] : [run.sessionId])), ...wakes.map((wake) => wake.sessionId)].map((id) => whenIdle(id)));

    return { deployments: runs.length, sessions: wakes.length };
};
