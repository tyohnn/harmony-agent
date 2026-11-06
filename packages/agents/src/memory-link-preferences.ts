import type { LinkPreference } from "@os-playground/apps";

import { inTenant, type LedgerState } from "./ledger";
import type { LinkPreferenceStore } from "./store-links";

/**
 * 메모리 장부의 「항상 이 앱으로 열기」. 열쇠는 `<테넌트>/<사람>/<호스트>` 라 Postgres 의 기본 키 `(tenant_id, user_id, key)` 와 같은 규칙이다.
 *
 * ⚠ 그 조직의 사람이 아니면 적지 않는다. Postgres 의 외래 키 `(tenant_id, user_id) → os.member` 와 같다.
 */
const keyOf = (tenantId: string, userId: string, key: string): string => `${tenantId}/${userId}/${key}`;

export const memoryLinkPreferences = (state: LedgerState, save: () => void): LinkPreferenceStore => ({
    saveLinkPreference: async (tenantId, preference) =>
    {
        if (!inTenant(state, tenantId, { type: "user", userId: preference.userId }))
        {
            return undefined;
        }

        const id = keyOf(tenantId, preference.userId, preference.key);
        const record: LinkPreference = {
            tenantId,
            userId: preference.userId,
            key: preference.key,
            appId: preference.appId,
            createdAt: state.linkPreferences[id]?.createdAt ?? preference.now,
            updatedAt: preference.now,
        };

        state.linkPreferences[id] = record;
        save();

        return { ...record };
    },
    getLinkPreference: async (tenantId, userId, key) =>
    {
        const found = state.linkPreferences[keyOf(tenantId, userId, key)];

        return found === undefined ? undefined : { ...found };
    },
    listLinkPreferences: async (tenantId, userId) =>
        Object.values(state.linkPreferences)
            .filter((row) => row.tenantId === tenantId && row.userId === userId)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key))
            .map((row) => ({ ...row })),
    deleteLinkPreference: async (tenantId, userId, key) =>
    {
        const id = keyOf(tenantId, userId, key);

        if (state.linkPreferences[id] === undefined)
        {
            return false;
        }

        delete state.linkPreferences[id];
        save();

        return true;
    },
});
