import type { Store } from "@os-playground/ledger";
import type { Invitation } from "@os-playground/org";

import { iso, type Database } from "./postgres-db";
import { toMember, type MemberRow } from "./postgres-teams";

export type MembershipLedger = Pick<Store, "setMemberRole" | "removeMember" | "createInvitation" | "listInvitations" | "revokeInvitation" | "acceptInvitation" | "findInvitation">;

/**
 * Postgres 장부의 구성원 빼기 · 역할과 초대(12c, `20261105960000_org_membership.sql`).
 *
 * ⚠ 뺀 사람의 행은 지우지 않고 뺀 때(`removed_at`)를 적는다. 그 사람이 남긴 메시지 · 끝낸 스레드가 그 행을 가리키기 때문이다. 팀원 · 프로젝트의
 *    초대는 지우고 진행 담당은 비운다. 넷을 트랜잭션 하나로 한다.
 * ⚠ 받기와 취소는 `accepted_at is null` 인 행만 고친다. 둘이 함께 받아도 하나만 받는다.
 * ⚠ 토큰의 해시로 찾는 일(`findInvitation`)만 `tenant_id` 로 좁히지 않는다. 링크를 연 사람은 아직 어느 조직인지 모른다.
 */
interface InvitationRow
{
    id: string;
    tenant_id: string;
    email: string;
    role: Invitation["role"];
    token_hash: string;
    invited_by: string;
    created_at: Date;
    expires_at: Date;
    accepted_at: Date | null;
    accepted_by: string | null;
    revoked_at: Date | null;
}

const toInvitation = (row: InvitationRow): Invitation => ({
    id: row.id,
    tenantId: row.tenant_id,
    email: row.email,
    role: row.role,
    tokenHash: row.token_hash,
    invitedBy: row.invited_by,
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at),
    ...(row.accepted_at === null ? {} : { acceptedAt: iso(row.accepted_at) }),
    ...(row.accepted_by === null ? {} : { acceptedBy: row.accepted_by }),
    ...(row.revoked_at === null ? {} : { revokedAt: iso(row.revoked_at) }),
});

// ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 주소에서 온 번호이므로 묻기 전에 걸러 없는 것으로 답한다
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HASH = /^[0-9a-f]{64}$/;

export const postgresMembership = ({ rows, transaction }: Database): MembershipLedger => ({
    setMemberRole: async (tenantId, userId, role) =>
    {
        if (!UUID.test(userId))
        {
            return undefined;
        }

        const [row] = await rows<MemberRow>("update org.member set role = $3 where tenant_id = $1 and user_id = $2 and removed_at is null returning *", [tenantId, userId, role]);

        return row === undefined ? undefined : toMember(row);
    },
    removeMember: async (tenantId, userId, now) =>
    {
        if (!UUID.test(userId))
        {
            return false;
        }

        return transaction(async (client) =>
        {
            const removed = await client.query("update org.member set removed_at = $3 where tenant_id = $1 and user_id = $2 and removed_at is null", [tenantId, userId, now]);

            if (removed.rowCount !== 1)
            {
                return false;
            }

            await client.query("delete from collab.team_member where tenant_id = $1 and user_id = $2", [tenantId, userId]);
            await client.query("delete from collab.project_invitee where tenant_id = $1 and user_id = $2", [tenantId, userId]);
            await client.query("update collab.project set coordinator_user_id = null where tenant_id = $1 and coordinator_user_id = $2", [tenantId, userId]);

            return true;
        });
    },
    createInvitation: async (tenantId, invitation) =>
    {
        if (!UUID.test(invitation.invitedBy))
        {
            return undefined;
        }

        const [row] = await rows<InvitationRow>(
            `insert into org.invitation (id, tenant_id, email, role, token_hash, invited_by, created_at, expires_at)
             select $1, $2, $3, $4, $5, $6, $7, $8
             where exists (select 1 from org.member where tenant_id = $2 and user_id = $6 and removed_at is null)
             returning *`,
            [invitation.id, tenantId, invitation.email, invitation.role, invitation.tokenHash, invitation.invitedBy, invitation.createdAt, invitation.expiresAt],
        );

        return row === undefined ? undefined : toInvitation(row);
    },
    listInvitations: async (tenantId) =>
        (await rows<InvitationRow>("select * from org.invitation where tenant_id = $1 order by created_at, id", [tenantId])).map(toInvitation),
    revokeInvitation: async (tenantId, id, now) =>
    {
        if (!UUID.test(id))
        {
            return undefined;
        }

        const [row] = await rows<InvitationRow>(
            `update org.invitation set revoked_at = coalesce(revoked_at, $3)
             where tenant_id = $1 and id = $2 and accepted_at is null returning *`,
            [tenantId, id, now],
        );

        return row === undefined ? undefined : toInvitation(row);
    },
    acceptInvitation: async (tenantId, id, accepted) =>
    {
        if (!UUID.test(id))
        {
            return undefined;
        }

        const [row] = await rows<InvitationRow>(
            `update org.invitation set accepted_at = $3, accepted_by = $4
             where tenant_id = $1 and id = $2 and accepted_at is null and revoked_at is null returning *`,
            [tenantId, id, accepted.now, accepted.userId],
        );

        return row === undefined ? undefined : toInvitation(row);
    },
    findInvitation: async (tokenHash) =>
    {
        if (!HASH.test(tokenHash))
        {
            return undefined;
        }

        const [row] = await rows<InvitationRow>("select * from org.invitation where token_hash = $1", [tokenHash]);

        return row === undefined ? undefined : toInvitation(row);
    },
});
