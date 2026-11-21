import type { Member, Store } from "@os-playground/agents";

import type { Database } from "./postgres-db";

/**
 * Postgres DB 의 조직의 사람(`os.member`, 10단계). 조직에서 뺀 사람(`removed_at`)은 명부에 없다.
 *
 * ⚠ 팀과 「전체」 팀은 2026-11-20 에 걷었다. 사람을 세워도 팀(`os.team_member`)에 넣지 않고, 그 표는 다음 마이그레이션이 지운다.
 */
export interface MemberRow
{
    tenant_id: string;
    user_id: string;
    role: Member["role"];
    name: string | null;
}

export const toMember = (row: MemberRow): Member => ({ tenantId: row.tenant_id, userId: row.user_id, role: row.role, ...(row.name === null ? {} : { name: row.name }) });

export type MemberLedger = Pick<Store, "ensureMember" | "listMembers">;

export const postgresMembers = ({ rows }: Database): MemberLedger => ({
    ensureMember: async (tenantId, member) =>
    {
        const [row] = await rows<MemberRow>(
            `insert into os.member (tenant_id, user_id, role, name) values ($1, $2, $3, $4)
             on conflict (tenant_id, user_id) do update set role = excluded.role, name = excluded.name, removed_at = null returning *`,
            [tenantId, member.userId, member.role, member.name ?? null],
        );

        return row === undefined ? { ...member, tenantId } : toMember(row);
    },
    listMembers: async (tenantId) => (await rows<MemberRow>("select * from os.member where tenant_id = $1 and removed_at is null order by user_id", [tenantId])).map(toMember),
});
