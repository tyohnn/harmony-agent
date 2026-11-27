import { ofTenant, type LedgerState } from "./ledger";
import type { WorkflowWaitStore } from "./store-workflow-waits";
import type { WorkflowWait } from "./workflow-wait";

/**
 * 메모리 DB 의 워크플로 기다림(2026-11-26). Postgres 의 기본 키(`workflow_wait (run_id, idx)`)와 닫는 `update … where closed_at is null` 과 같은 규칙이다.
 */
export const memoryWorkflowWaits = (state: LedgerState, save: () => void): WorkflowWaitStore =>
{
    const waitsOf = (runId: string): Array<WorkflowWait> => state.workflowWaits[runId] ?? [];

    return {
        openWorkflowWait: async (tenantId, runId, next) =>
        {
            const run = ofTenant(state.workflowRuns, tenantId, runId);
            if (run?.status !== "running")
            {
                return undefined;
            }

            const existing = waitsOf(runId).find((row) => row.index === next.index);
            if (existing !== undefined)
            {
                return { wait: structuredClone(existing), created: false };
            }

            const wait: WorkflowWait = {
                runId,
                tenantId,
                index: next.index,
                kind: next.kind,
                name: next.name,
                ...(next.detail === undefined ? {} : { detail: structuredClone(next.detail) }),
                openedAt: next.now,
                deadline: next.deadline,
            };

            state.workflowWaits[runId] = [...waitsOf(runId), wait].sort((a, b) => a.index - b.index);
            save();

            return { wait: structuredClone(wait), created: true };
        },
        listWorkflowWaits: async (tenantId, runId) =>
            ofTenant(state.workflowRuns, tenantId, runId) === undefined ? [] : structuredClone(waitsOf(runId)),
        closeWorkflowWait: async (tenantId, runId, index, close) =>
        {
            const run = ofTenant(state.workflowRuns, tenantId, runId);
            const found = waitsOf(runId).find((row) => row.index === index);

            const delivered = close.answeredBy?.startsWith("webhook:") === true && waitsOf(runId).some((row) => row.answeredBy === close.answeredBy);

            if (run?.status !== "running" || found === undefined || found.closedAt !== undefined || delivered)
            {
                return undefined;
            }

            const closed: WorkflowWait = {
                ...found,
                closedAt: close.now,
                ...(close.answer === undefined ? {} : { answer: structuredClone(close.answer) }),
                ...(close.answeredBy === undefined ? {} : { answeredBy: close.answeredBy }),
            };

            state.workflowWaits[runId] = waitsOf(runId).map((row) => (row.index === index ? closed : row));
            save();

            return structuredClone(closed);
        },
    };
};
