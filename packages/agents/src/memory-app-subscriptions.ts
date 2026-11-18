import type { AppSubscription } from "@os-playground/apps";

import { ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";

export type AppSubscriptionLedger = Pick<Store, "saveAppSubscription" | "getAppSubscription" | "listAppSubscriptions" | "deleteAppSubscription">;

/**
 * 메모리 DB 의 앱 이벤트 구독(8b). 앱 하나 · 배포 하나에 구독 하나다. Postgres 의 유일 색인 `(tenant_id, app_id, deployment_id)` 과
 * 같은 규칙이다.
 *
 * ⚠ 다시 세우면 있던 구독의 번호와 만든 때를 둔다. 앱에 넘긴 콜백 주소가 구독 번호로 서기 때문이다.
 */
export const memoryAppSubscriptions = (state: LedgerState, save: () => void): AppSubscriptionLedger => ({
    saveAppSubscription: async (tenantId, subscription) =>
    {
        if (ofTenant(state.agentInstances, tenantId, subscription.deploymentId) === undefined)
        {
            return undefined;
        }

        const existing = Object.values(state.appSubscriptions)
            .find((row) => row.tenantId === tenantId && row.appId === subscription.appId && row.deploymentId === subscription.deploymentId);
        const record: AppSubscription = {
            id: existing?.id ?? subscription.id,
            tenantId,
            appId: subscription.appId,
            deploymentId: subscription.deploymentId,
            eventNames: [...subscription.eventNames],
            secret: subscription.secret,
            status: subscription.status,
            createdAt: existing?.createdAt ?? subscription.now,
            updatedAt: subscription.now,
        };

        state.appSubscriptions[record.id] = record;
        save();

        return structuredClone(record);
    },
    getAppSubscription: async (tenantId, id) =>
    {
        const found = ofTenant(state.appSubscriptions, tenantId, id);

        return found === undefined ? undefined : structuredClone(found);
    },
    listAppSubscriptions: async (tenantId, filter = {}) =>
        Object.values(state.appSubscriptions)
            .filter((row) => row.tenantId === tenantId)
            .filter((row) => filter.appId === undefined || row.appId === filter.appId)
            .filter((row) => filter.deploymentId === undefined || row.deploymentId === filter.deploymentId)
            .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
            .map((row) => structuredClone(row)),
    deleteAppSubscription: async (tenantId, id) =>
    {
        if (ofTenant(state.appSubscriptions, tenantId, id) === undefined)
        {
            return false;
        }

        delete state.appSubscriptions[id];
        save();

        return true;
    },
});
