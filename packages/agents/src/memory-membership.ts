import type { LedgerState } from "./ledger";
import type { Invitation } from "./organization";
import type { Store } from "./store";

export type MembershipLedger = Pick<Store, "setMemberRole" | "removeMember" | "createInvitation" | "listInvitations" | "revokeInvitation" | "acceptInvitation">;

/**
 * 메모리 DB 의 구성원 제거하기 · 역할과 초대(12c).
 *
 * ⚠ 뺀 사람은 명부(`members`)에서 삭제한다. 메모리 DB 에는 외래 키가 없어 그 사람이 남긴 메시지 · 끝낸 스레드 · 연 세션은 그대로 남는다.
 *    Postgres 는 그 행들이 명부를 가리키므로 행을 삭제하지 않고 뺀 때(`removed_at`)를 적는다.
 * ⚠ 팀원 · 프로젝트의 초대에서도 함께 뺀다. 채널의 구성원은 거기서 나오므로 채널에서도 빠진다. 사람은 프로젝트의 코디네이터를 맡지 못하므로
 *    코디네이터는 건드리지 않는다.
 */
export const memoryMembership = (state: LedgerState, save: () => void): MembershipLedger =>
{
    const copy = (row: Invitation): Invitation => ({ ...row });

    const invitationOf = (tenantId: string, id: string): Invitation | undefined =>
    {
        const found = state.invitations[id];

        return found?.tenantId === tenantId ? found : undefined;
    };

    return {
        setMemberRole: async (tenantId, userId, role) =>
        {
            const found = state.members[tenantId]?.[userId];

            if (found === undefined)
            {
                return undefined;
            }

            const next = { ...found, role };

            state.members[tenantId] = { ...(state.members[tenantId] ?? {}), [userId]: next };
            save();

            return { ...next };
        },
        removeMember: async (tenantId, userId) =>
        {
            const members = state.members[tenantId];

            if (members?.[userId] === undefined)
            {
                return false;
            }

            const { [userId]: _removed, ...rest } = members;

            state.members[tenantId] = rest;

            for (const team of Object.values(state.teams).filter((row) => row.tenantId === tenantId))
            {
                state.teams[team.id] = { ...team, members: team.members.filter((member) => !(member.type === "user" && member.userId === userId)) };
            }

            for (const project of Object.values(state.projects).filter((row) => row.tenantId === tenantId))
            {
                state.invitees[project.id] = (state.invitees[project.id] ?? []).filter((invitee) => !(invitee.type === "user" && invitee.userId === userId));
            }

            save();

            return true;
        },
        createInvitation: async (tenantId, invitation) =>
        {
            if (state.members[tenantId]?.[invitation.invitedBy] === undefined)
            {
                return undefined;
            }

            const record: Invitation = { ...invitation, tenantId };

            state.invitations[record.id] = record;
            save();

            return copy(record);
        },
        listInvitations: async (tenantId) =>
            Object.values(state.invitations)
                .filter((row) => row.tenantId === tenantId)
                .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
                .map(copy),
        revokeInvitation: async (tenantId, id, now) =>
        {
            const found = invitationOf(tenantId, id);

            if (found === undefined || found.acceptedAt !== undefined)
            {
                return undefined;
            }

            if (found.revokedAt !== undefined)
            {
                return copy(found);
            }

            const next: Invitation = { ...found, revokedAt: now };

            state.invitations[id] = next;
            save();

            return copy(next);
        },
        acceptInvitation: async (tenantId, id, accepted) =>
        {
            const found = invitationOf(tenantId, id);

            if (found === undefined || found.acceptedAt !== undefined || found.revokedAt !== undefined)
            {
                return undefined;
            }

            const next: Invitation = { ...found, acceptedAt: accepted.now, acceptedBy: accepted.userId };

            state.invitations[id] = next;
            save();

            return copy(next);
        },
    };
};
