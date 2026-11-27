import { type KernelEnv, systemKernel } from "./config";
import { wakeSessions } from "./session-wakes";
import { whenIdle } from "./idle";
import { deliverThreadNotes } from "./thread-notes";
import { watchTasks } from "./task-watch";
import { tickProjectTriggers } from "./project-triggers";
import { tick } from "./wake";
import { tickProjectWorkflows } from "./workflow/triggers";

/**
 * 한 조직의 시계 한 번(2026-11-06): 프로젝트의 스케줄러(`tickProjectTriggers`) · 워크플로의 일정(`tickProjectWorkflows`, 2026-11-27) · 앱이 청한 재실행(`tick`)과 세션의 재실행(`wakeSessions`)을 처리하고, 띄운 턴이 모두 끝날 때까지 기다린다.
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
    // ⚠ 워크플로의 일정은 실행을 넘기고 곧바로 돌아온다. 실행은 Workflow(또는 이 프로세스)가 이어 돌려 여기서 기다리지 않는다
    const flows = await tickProjectWorkflows(config, now);
    const wakes = await wakeSessions(config, now);
    // ⚠ 넘기기 전에 프로세스가 멈춘 끝난 스레드를 저장된 커서 뒤부터 이어 넘긴다(2026-11-19). 깨운 채널 세션의 턴은 기다리지 않는다
    await deliverThreadNotes(systemKernel(tenantId, "channel", env)).catch((error: unknown) => console.error("[kernel] 끝난 스레드를 이어 넘기지 못했어요", error));
    // ⚠ 작업 감시자도 저장된 커서 뒤부터 이어 넘긴다(2026-11-23). 감시자가 실행한 턴은 기다리지 않는다
    await watchTasks(systemKernel(tenantId, "channel", env)).catch((error: unknown) => console.error("[kernel] 작업 감시자를 이어 실행하지 못했어요", error));

    await Promise.all([...runs.flatMap((run) => ("sessionId" in run ? [run.sessionId] : [])), ...fired.map((each) => each.sessionId), ...wakes.map((wake) => wake.sessionId)].map((id) => whenIdle(id)));

    return { deployments: runs.length + fired.length + flows.length, sessions: wakes.length };
};
