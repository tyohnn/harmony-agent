import type { Membership } from "./identity";
import type { LedgerState } from "./ledger";
import type { Store } from "./store";

export type IdentityLedger = Pick<Store, "listTenants" | "listMemberships" | "locateTenant" | "ensureLocalAccount" | "findLocalAccount" | "renameLocalAccount" | "findLocalAccountByUser" | "findInvitation">;

/**
 * 메모리 DB 의 조직을 가리지 않는 읽기(12단계): 조직 모두 · 사람의 소속 · 줄의 조직 · 로컬 계정, 토큰의 해시로 찾는 초대(12c).
 *
 * ⚠ 목록은 조직 번호 차례다. Postgres DB 의 `order by tenant_id` 와 같다.
 */
export const memoryIdentity = (state: LedgerState, save: () => void): IdentityLedger => ({
    listTenants: async () => Object.values(state.tenants).sort((left, right) => left.id.localeCompare(right.id)).map((tenant) => ({ ...tenant })),
    listMemberships: async (userId) =>
        Object.entries(state.members)
            .flatMap(([tenantId, members]): ReadonlyArray<Membership> =>
            {
                const member = members[userId];
                const tenant = state.tenants[tenantId];

                return member === undefined || tenant === undefined
                    ? []
                    : [{ tenantId, tenantName: tenant.name, userId, role: member.role, ...(member.name === undefined ? {} : { name: member.name }) }];
            })
            .sort((left, right) => left.tenantId.localeCompare(right.tenantId)),
    locateTenant: async (row) =>
    {
        switch (row.kind)
        {
            case "deployment":
                return state.agentInstances[row.id]?.tenantId;
            case "app_subscription":
                return state.appSubscriptions[row.id]?.tenantId;
            case "project_trigger":
                return state.projectTriggers[row.id]?.tenantId;
        }
    },
    ensureLocalAccount: async (account) =>
    {
        const found = state.localAccounts[account.email];

        if (found !== undefined)
        {
            return { ...found };
        }

        state.localAccounts[account.email] = { ...account };
        save();

        return { ...account };
    },
    findLocalAccount: async (email) =>
    {
        const found = state.localAccounts[email];

        return found === undefined ? undefined : { ...found };
    },
    renameLocalAccount: async (email, name) =>
    {
        const found = state.localAccounts[email];

        if (found === undefined)
        {
            return undefined;
        }

        state.localAccounts[email] = { ...found, name };
        save();

        return { ...found, name };
    },
    findLocalAccountByUser: async (userId) =>
    {
        const found = Object.values(state.localAccounts).find((account) => account.userId === userId);

        return found === undefined ? undefined : { ...found };
    },
    findInvitation: async (tokenHash) =>
    {
        const found = Object.values(state.invitations).find((invitation) => invitation.tokenHash === tokenHash);

        return found === undefined ? undefined : { ...found };
    },
});
