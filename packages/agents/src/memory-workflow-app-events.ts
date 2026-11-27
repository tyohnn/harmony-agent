import { ofTenant, type LedgerState } from "./ledger";
import type { WorkflowAppEventStore } from "./store-workflow-app-events";
import type { WorkflowAppSubscription } from "./workflow-record";

/**
 * 메모리 DB 의 워크플로 앱 이벤트 구독(2026-11-27).
 *
 * ⚠ (워크플로, 앱, 이벤트)마다 한 줄이다. Postgres 의 유일 색인 `workflow_app_event_target` 과 같다.
 * ⚠ 워크플로가 그 조직의 것인지는 워크플로 줄로 본다. 구독 줄의 조직은 그 워크플로의 조직과 늘 같다.
 */
const order = (left: WorkflowAppSubscription, right: WorkflowAppSubscription): number =>
{
    const a = `${left.appId}\u0000${left.event}`;
    const b = `${right.appId}\u0000${right.event}`;

    return a < b ? -1 : a > b ? 1 : 0;
};

export const memoryWorkflowAppEvents = (state: LedgerState, save: () => void): WorkflowAppEventStore =>
{
    const mine = (tenantId: string, id: string) =>
    {
        const found = state.workflowAppSubscriptions[id];

        return found?.subscription.tenantId === tenantId ? found : undefined;
    };

    return {
        listWorkflowAppSubscriptions: async (tenantId, workflowId) =>
            Object.values(state.workflowAppSubscriptions)
                .map((row) => row.subscription)
                .filter((row) => row.tenantId === tenantId && row.workflowId === workflowId)
                .sort(order)
                .map((row) => structuredClone(row)),
        getWorkflowAppSubscription: async (tenantId, id) =>
        {
            const found = mine(tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        openWorkflowAppSubscription: async (tenantId, wanted) =>
        {
            if (ofTenant(state.workflows, tenantId, wanted.workflowId) === undefined)
            {
                return undefined;
            }

            const existing = Object.values(state.workflowAppSubscriptions)
                .find((row) => row.subscription.workflowId === wanted.workflowId && row.subscription.appId === wanted.appId && row.subscription.event === wanted.event);

            if (existing !== undefined)
            {
                return structuredClone(existing);
            }

            const subscription: WorkflowAppSubscription = {
                id: wanted.id,
                tenantId,
                workflowId: wanted.workflowId,
                appId: wanted.appId,
                event: wanted.event,
                status: "pending",
                createdAt: wanted.now,
                updatedAt: wanted.now,
            };

            state.workflowAppSubscriptions[wanted.id] = { subscription, secret: wanted.secret };
            save();

            return { subscription: structuredClone(subscription), secret: wanted.secret };
        },
        activateWorkflowAppSubscription: async (tenantId, id, now) =>
        {
            const found = mine(tenantId, id);

            if (found === undefined)
            {
                return undefined;
            }

            const subscription: WorkflowAppSubscription = { ...found.subscription, status: "active", updatedAt: now };

            state.workflowAppSubscriptions[id] = { subscription, secret: found.secret };
            save();

            return structuredClone(subscription);
        },
        dropWorkflowAppSubscription: async (tenantId, id) =>
        {
            if (mine(tenantId, id) === undefined)
            {
                return false;
            }

            delete state.workflowAppSubscriptions[id];
            save();

            return true;
        },
    };
};
