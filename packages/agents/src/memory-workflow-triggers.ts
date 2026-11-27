import { ofTenant, type LedgerState } from "./ledger";
import type { WorkflowTriggerStore } from "./store-workflow-triggers";
import type { ScheduledWorkflow, WorkflowRun } from "./workflow-record";

/**
 * 메모리 DB 의 워크플로 트리거(2026-11-27).
 *
 * ⚠ 일정은 켜진 워크플로의 지금 버전에서만 읽는다. Postgres 의 `workflow.version = workflow_version.version` 조인과 같은 규칙이다.
 * ⚠ 비밀은 워크플로마다 한 줄이다. Postgres 의 `workflow_hook` 기본 키와 같다.
 * ⚠ 트리거의 실행은 같은 번호 · 도는 실행의 수 · 켜짐을 보고 한 번에 연다. 메모리 DB 는 한 스레드라 Postgres 의 워크플로 줄 잠금과 같은 결과다.
 */
export const memoryWorkflowTriggers = (state: LedgerState, save: () => void): WorkflowTriggerStore => ({
    listScheduledWorkflows: async (tenantId) =>
        Object.values(state.workflows)
            .filter((row) => row.tenantId === tenantId && row.enabled)
            .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
            .flatMap((workflow): ReadonlyArray<ScheduledWorkflow> =>
            {
                const current = (state.workflowVersions[workflow.id] ?? []).find((row) => row.version === workflow.version);
                const schedules = (current?.triggers ?? []).flatMap((trigger) => (trigger.kind === "schedule" ? [structuredClone(trigger)] : []));

                return schedules.length === 0 ? [] : [{ workflow: structuredClone(workflow), schedules }];
            }),
    startTriggeredWorkflowRun: async (tenantId, run) =>
    {
        const workflow = ofTenant(state.workflows, tenantId, run.workflowId);

        if (workflow === undefined)
        {
            return { kind: "missing" };
        }

        if (!workflow.enabled)
        {
            return { kind: "disabled" };
        }

        const runs = Object.values(state.workflowRuns).filter((row) => row.workflowId === workflow.id);

        if (runs.some((row) => row.triggerKey === run.triggerKey) || state.workflowRuns[run.id] !== undefined)
        {
            return { kind: "duplicate" };
        }

        if (runs.filter((row) => row.status === "running").length >= run.maxRunning)
        {
            return { kind: "busy" };
        }

        const started: WorkflowRun = {
            id: run.id,
            tenantId,
            workflowId: workflow.id,
            version: workflow.version,
            startedBy: run.startedBy,
            input: structuredClone(run.input),
            triggerKey: run.triggerKey,
            status: "running",
            startedAt: run.now,
        };

        state.workflowRuns[run.id] = started;
        state.workflowSteps[run.id] = [];
        save();

        return { kind: "ok", run: structuredClone(started) };
    },
    getWorkflowHookSecret: async (tenantId, workflowId) =>
    {
        const found = state.workflowHooks[workflowId];

        return found?.tenantId === tenantId ? found.secret : undefined;
    },
    ensureWorkflowHookSecret: async (tenantId, workflowId, candidate, now) =>
    {
        if (ofTenant(state.workflows, tenantId, workflowId) === undefined)
        {
            return undefined;
        }

        const existing = state.workflowHooks[workflowId];

        if (existing !== undefined)
        {
            return existing.secret;
        }

        state.workflowHooks[workflowId] = { tenantId, secret: candidate, updatedAt: now };
        save();

        return candidate;
    },
    setWorkflowHookSecret: async (tenantId, workflowId, secret, now) =>
    {
        if (ofTenant(state.workflows, tenantId, workflowId) === undefined)
        {
            return false;
        }

        state.workflowHooks[workflowId] = { tenantId, secret, updatedAt: now };
        save();

        return true;
    },
});
