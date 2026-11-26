import { ofTenant, type LedgerState } from "./ledger";
import type { WorkflowStore } from "./store-workflows";
import type { Workflow, WorkflowRun, WorkflowSummary, WorkflowVersion } from "./workflow-record";

/**
 * 메모리 DB 의 워크플로(2026-11-26).
 *
 * ⚠ 같은 프로젝트에서 이름이 같으면 같은 워크플로다. Postgres 의 유일 제약(`workflow (tenant_id, project_id, name)`)과 같은 규칙이다.
 * ⚠ 단계는 자리마다 한 번만, 끝난 실행에는 붙지 않는다. Postgres 의 기본 키와 `workflow_step_open` 트리거와 같은 규칙이다.
 */
/** 글자 단위(코드 포인트) 차례. Postgres 의 `collate "C"`(UTF-8 바이트 차례)와 같은 차례다 */
const byCodePoint = (a: string, b: string): number =>
{
    const [left, right] = [[...a], [...b]];

    for (let i = 0; i < Math.min(left.length, right.length); i += 1)
    {
        const gap = (left[i]?.codePointAt(0) ?? 0) - (right[i]?.codePointAt(0) ?? 0);
        if (gap !== 0)
        {
            return gap;
        }
    }

    return left.length - right.length;
};

/** 실행의 차례. 연 시각, 같으면 번호다. 시각은 ISO 글이라 글자 차례가 시각 차례다 */
const byStart = (a: WorkflowRun, b: WorkflowRun): number => byCodePoint(a.startedAt, b.startedAt) || byCodePoint(a.id, b.id);

export const memoryWorkflows = (state: LedgerState, save: () => void): WorkflowStore =>
{
    const lastRunOf = (workflowId: string): WorkflowSummary["lastRun"] =>
    {
        const last = Object.values(state.workflowRuns)
            .filter((run) => run.workflowId === workflowId)
            .sort(byStart)
            .at(-1);

        return last === undefined ? undefined : { id: last.id, status: last.status, startedAt: last.startedAt };
    };

    return {
        listWorkflows: async (tenantId, projectId) =>
            Object.values(state.workflows)
                .filter((row) => row.tenantId === tenantId && row.projectId === projectId)
                .sort((a, b) => byCodePoint(a.name, b.name))
                .map((row): WorkflowSummary =>
                {
                    const lastRun = lastRunOf(row.id);

                    return lastRun === undefined ? structuredClone(row) : { ...structuredClone(row), lastRun };
                }),
        getWorkflow: async (tenantId, id) =>
        {
            const found = ofTenant(state.workflows, tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        deployWorkflow: async (tenantId, next) =>
        {
            if (ofTenant(state.projects, tenantId, next.projectId) === undefined)
            {
                return undefined;
            }

            const existing = Object.values(state.workflows).find((row) => row.tenantId === tenantId && row.projectId === next.projectId && row.name === next.name);
            const workflow: Workflow = existing === undefined
                ? { id: next.id, tenantId, projectId: next.projectId, name: next.name, version: 1, enabled: true, createdAt: next.now, updatedAt: next.now }
                : { ...existing, version: existing.version + 1, enabled: true, updatedAt: next.now };
            const version: WorkflowVersion = {
                workflowId: workflow.id,
                tenantId,
                version: workflow.version,
                source: next.source,
                triggers: structuredClone(next.triggers),
                apps: [...next.apps],
                ...(next.deployedBy === undefined ? {} : { deployedBy: next.deployedBy }),
                createdAt: next.now,
            };

            state.workflows[workflow.id] = workflow;
            state.workflowVersions[workflow.id] = [...(state.workflowVersions[workflow.id] ?? []), version];
            save();

            return structuredClone({ workflow, version });
        },
        getWorkflowVersion: async (tenantId, workflowId, version) =>
        {
            if (ofTenant(state.workflows, tenantId, workflowId) === undefined)
            {
                return undefined;
            }

            const found = (state.workflowVersions[workflowId] ?? []).find((row) => row.version === version);

            return found === undefined ? undefined : structuredClone(found);
        },
        setWorkflowEnabled: async (tenantId, id, enabled, now) =>
        {
            const found = ofTenant(state.workflows, tenantId, id);

            if (found === undefined)
            {
                return undefined;
            }

            const next: Workflow = { ...found, enabled, updatedAt: now };

            state.workflows[id] = next;
            save();

            return structuredClone(next);
        },
        startWorkflowRun: async (tenantId, run) =>
        {
            const workflow = ofTenant(state.workflows, tenantId, run.workflowId);

            if (workflow === undefined || !workflow.enabled || state.workflowRuns[run.id] !== undefined)
            {
                return undefined;
            }

            const started: WorkflowRun = { id: run.id, tenantId, workflowId: workflow.id, version: workflow.version, startedBy: run.startedBy, input: structuredClone(run.input), status: "running", startedAt: run.now };

            state.workflowRuns[run.id] = started;
            state.workflowSteps[run.id] = [];
            save();

            return structuredClone(started);
        },
        getWorkflowRun: async (tenantId, id) =>
        {
            const found = ofTenant(state.workflowRuns, tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        listWorkflowRuns: async (tenantId, workflowId, limit) =>
            Object.values(state.workflowRuns)
                .filter((run) => run.tenantId === tenantId && run.workflowId === workflowId)
                .sort((a, b) => byStart(b, a))
                .slice(0, limit)
                .map((run) => structuredClone(run)),
        appendWorkflowStep: async (tenantId, runId, step) =>
        {
            const run = ofTenant(state.workflowRuns, tenantId, runId);
            const steps = state.workflowSteps[runId] ?? [];

            if (run?.status !== "running" || steps.some((row) => row.index === step.index))
            {
                return false;
            }

            state.workflowSteps[runId] = [...steps, structuredClone(step)].sort((a, b) => a.index - b.index);
            save();

            return true;
        },
        listWorkflowSteps: async (tenantId, runId) =>
            ofTenant(state.workflowRuns, tenantId, runId) === undefined ? [] : structuredClone(state.workflowSteps[runId] ?? []),
        finishWorkflowRun: async (tenantId, id, end, now) =>
        {
            const run = ofTenant(state.workflowRuns, tenantId, id);

            if (run?.status !== "running")
            {
                return undefined;
            }

            const next: WorkflowRun = end.status === "done"
                ? { ...run, status: "done", endedAt: now, result: structuredClone(end.result) }
                : { ...run, status: "failed", endedAt: now, error: { ...end.error } };

            state.workflowRuns[id] = next;
            save();

            return structuredClone(next);
        },
    };
};
