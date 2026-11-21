import type { LedgerState } from "./ledger";
import type { Member } from "./roster";
import type { Store } from "./store";

export type MemberLedger = Pick<Store, "ensureMember" | "listMembers">;

/**
 * 메모리 DB 의 조직의 사람(10단계). 팀과 「전체」 팀은 2026-11-20 에 걷어, 사람을 세워도 팀에 넣지 않는다.
 *
 * ⚠ 조직에서 뺀 사람(`removed`)은 `memory-membership.ts` 가 다룬다. 다시 세우면 다시 구성원이 된다.
 */
export const memoryMembers = (state: LedgerState, save: () => void): MemberLedger => ({
    ensureMember: async (tenantId, member) =>
    {
        const record: Member = { ...member, tenantId };

        state.members[tenantId] = { ...(state.members[tenantId] ?? {}), [member.userId]: record };
        save();

        return { ...record };
    },
    listMembers: async (tenantId) => Object.values(state.members[tenantId] ?? {}).sort((left, right) => left.userId.localeCompare(right.userId)).map((member) => ({ ...member })),
});
