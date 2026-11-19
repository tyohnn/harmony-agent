import type { AppCall, AppGrant, AppWake } from "@os-playground/apps";

import { ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";

export type AppAccessLedger = Pick<
    Store,
    "saveAppGrant" | "getAppGrant" | "listAppGrants" | "deleteAppGrant" | "recordAppCall" | "listAppCalls" | "scheduleAppWake" | "dueAppWakes" | "settleAppWake" | "listAppWakes"
>;

/**
 * 메모리 DB 의 앱 접근(9단계): 동의 · 앱이 한 일 · 재실행. Postgres 의 `app_grant` · `app_call` · `app_wake` 와 같은 규칙이다.
 *
 * ⚠ 동의는 (조직, 사람, 앱)마다 하나다(`<테넌트>/<사람>/<앱>` 키, 2026-11-18). 다시 적으면 처음 동의한 때를 둔다. 그 조직의 사람이 아니면 받지 않는다
 *    (Postgres 의 `person_app_grant` 외래 키와 같다).
 * ⚠ 앱이 한 일은 덧붙이기만 한다. 최근 것을 앞에 주려고 덧붙인 턴을 거꾸로 읽는다.
 * ⚠ 재실행은 기다리는 것만 끝낼 수 있다. 실행하는 쪽이 둘이어도 먼저 끝낸 쪽만 받는다.
 */
const grantKey = (tenantId: string, userId: string, appId: string): string => `${tenantId}/${userId}/${appId}`;

export const memoryAppAccess = (state: LedgerState, save: () => void): AppAccessLedger => ({
    saveAppGrant: async (tenantId, grant) =>
    {
        if (state.members[tenantId]?.[grant.userId] === undefined)
        {
            return Promise.reject(new Error(`그 조직의 사람이 아니라 동의를 적지 못해요: ${grant.userId}`));
        }

        const key = grantKey(tenantId, grant.userId, grant.appId);
        const previous = state.appGrants[key];
        const record: AppGrant = {
            tenantId,
            userId: grant.userId,
            appId: grant.appId,
            permissions: [...grant.permissions],
            shareConversations: grant.shareConversations ?? previous?.shareConversations ?? false,
            grantedAt: previous?.grantedAt ?? grant.now,
            updatedAt: grant.now,
        };

        state.appGrants[key] = record;
        save();

        return structuredClone(record);
    },
    getAppGrant: async (tenantId, userId, appId) =>
    {
        const found = state.appGrants[grantKey(tenantId, userId, appId)];

        return found === undefined ? undefined : structuredClone(found);
    },
    listAppGrants: async (tenantId, userId) =>
        Object.values(state.appGrants).filter((row) => row.tenantId === tenantId && row.userId === userId).sort((left, right) => left.appId.localeCompare(right.appId)).map((row) => structuredClone(row)),
    deleteAppGrant: async (tenantId, userId, appId) =>
    {
        const key = grantKey(tenantId, userId, appId);

        if (state.appGrants[key] === undefined)
        {
            return false;
        }

        delete state.appGrants[key];
        save();

        return true;
    },

    recordAppCall: async (tenantId, call) =>
    {
        const record: AppCall = { ...structuredClone(call), tenantId };

        state.appCalls = [...state.appCalls, record];
        save();

        return structuredClone(record);
    },
    listAppCalls: async (tenantId, filter = {}) =>
    {
        const rows = [...state.appCalls]
            .reverse()
            .filter((row) => row.tenantId === tenantId)
            .filter((row) => filter.appId === undefined || row.appId === filter.appId)
            .filter((row) => filter.sessionId === undefined || row.sessionId === filter.sessionId)
            .filter((row) => filter.api === undefined || row.api === filter.api);

        return (filter.limit === undefined ? rows : rows.slice(0, filter.limit)).map((row) => structuredClone(row));
    },

    scheduleAppWake: async (tenantId, wake) =>
    {
        if (ofTenant(state.agentInstances, tenantId, wake.deploymentId) === undefined)
        {
            return undefined;
        }

        const record: AppWake = { ...structuredClone(wake), tenantId, status: "pending" };

        state.appWakes[record.id] = record;
        save();

        return structuredClone(record);
    },
    dueAppWakes: async (tenantId, now) =>
        Object.values(state.appWakes)
            .filter((row) => row.tenantId === tenantId && row.status === "pending" && Date.parse(row.at) <= Date.parse(now))
            .sort((left, right) => left.at.localeCompare(right.at))
            .map((row) => structuredClone(row)),
    settleAppWake: async (tenantId, id, settled) =>
    {
        const found = ofTenant(state.appWakes, tenantId, id);

        if (found === undefined || found.status !== "pending")
        {
            return undefined;
        }

        const record: AppWake = { ...found, status: settled.status, settledAt: settled.now, ...(settled.runId === undefined ? {} : { runId: settled.runId }) };

        state.appWakes[id] = record;
        save();

        return structuredClone(record);
    },
    listAppWakes: async (tenantId, filter = {}) =>
        Object.values(state.appWakes)
            .filter((row) => row.tenantId === tenantId)
            .filter((row) => filter.deploymentId === undefined || row.deploymentId === filter.deploymentId)
            .filter((row) => filter.appId === undefined || row.appId === filter.appId)
            .sort((left, right) => left.at.localeCompare(right.at))
            .map((row) => structuredClone(row)),
});
