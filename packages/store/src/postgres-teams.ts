import type { ChannelVisibility, Team } from "@os-playground/collab";
import type { Store } from "@os-playground/ledger";
import type { Member } from "@os-playground/org";

import { actorValues, IN_TENANT, iso, isoText, toActor, type ActorColumns, type Database } from "./postgres-db";

/**
 * Postgres 장부의 조직의 사람(`org.member`)과 팀(`collab.team` · `collab.team_member`, 10단계).
 *
 * ⚠ 팀장 칸은 그 팀의 에이전트 팀원 행을 가리키는 외래 키다. 팀원에서 빠지면 표가 팀장 칸을 비운다(`on delete set null`).
 *    팀원이 아닌 에이전트를 팀장으로 적는 일은 외래 키가 막기 전에 `exists` 로 먼저 걸러 `undefined` 로 답한다.
 */
export interface MemberRow
{
    tenant_id: string;
    user_id: string;
    role: Member["role"];
    name: string | null;
}

interface TeamRow
{
    id: string;
    tenant_id: string;
    name: string;
    lead_instance_id: string | null;
    visibility: ChannelVisibility;
    purpose: string | null;
    created_at: Date;
    members: Array<ActorColumns & { joined_at: string }>;
}

const TEAM_QUERY = `
    select t.id, t.tenant_id, t.name, t.lead_instance_id, t.visibility, t.purpose, t.created_at,
           coalesce((select json_agg(json_build_object('user_id', m.user_id, 'instance_id', m.instance_id, 'joined_at', m.joined_at) order by m.joined_at)
                     from collab.team_member m where m.team_id = t.id), '[]') as members
    from collab.team t
    where t.tenant_id = $1 and ($2::uuid is null or t.id = $2)
    order by t.created_at`;

export const toMember = (row: MemberRow): Member => ({ tenantId: row.tenant_id, userId: row.user_id, role: row.role, ...(row.name === null ? {} : { name: row.name }) });

const toTeam = (row: TeamRow): Team => ({
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    createdAt: iso(row.created_at),
    members: row.members.map((member) => ({ ...toActor(member), joinedAt: isoText(member.joined_at) })),
    visibility: row.visibility,
    ...(row.purpose === null ? {} : { purpose: row.purpose }),
    ...(row.lead_instance_id === null ? {} : { leadInstanceId: row.lead_instance_id }),
});

export type TeamLedger = Pick<Store, "ensureMember" | "listMembers" | "createTeam" | "getTeam" | "listTeams" | "addTeamMember" | "removeTeamMember" | "setTeamLead" | "setTeamPurpose">;

export const postgresTeams = ({ rows }: Database): TeamLedger =>
{
    const teamOf = async (tenantId: string, id: string): Promise<Team | undefined> =>
    {
        const [row] = await rows<TeamRow>(TEAM_QUERY, [tenantId, id]);

        return row === undefined ? undefined : toTeam(row);
    };

    return {
        ensureMember: async (tenantId, member) =>
        {
            const [row] = await rows<MemberRow>(
                `insert into org.member (tenant_id, user_id, role, name) values ($1, $2, $3, $4)
                 on conflict (tenant_id, user_id) do update set role = excluded.role, name = excluded.name, removed_at = null returning *`,
                [tenantId, member.userId, member.role, member.name ?? null],
            );

            return row === undefined ? { ...member, tenantId } : toMember(row);
        },
        listMembers: async (tenantId) => (await rows<MemberRow>("select * from org.member where tenant_id = $1 and removed_at is null order by user_id", [tenantId])).map(toMember),

        createTeam: async (tenantId, team) =>
        {
            const visibility = team.visibility ?? "public";

            await rows(
                "insert into collab.team (id, tenant_id, name, visibility, purpose, created_at) values ($1, $2, $3, $4, $5, $6)",
                [team.id, tenantId, team.name, visibility, team.purpose ?? null, team.createdAt],
            );

            return { ...team, tenantId, members: [], visibility };
        },
        getTeam: teamOf,
        listTeams: async (tenantId) => (await rows<TeamRow>(TEAM_QUERY, [tenantId, null])).map(toTeam),
        addTeamMember: async (tenantId, teamId, member, now) =>
        {
            const [userId, instanceId] = actorValues(member);
            const allowed = await rows(`select 1 from collab.team where tenant_id = $1 and id = $2 and ${IN_TENANT("$3", "$4")}`, [tenantId, teamId, userId, instanceId]);

            if (allowed.length === 0)
            {
                return undefined;
            }

            await rows("insert into collab.team_member (team_id, tenant_id, user_id, instance_id, joined_at) values ($2, $1, $3, $4, $5) on conflict do nothing", [tenantId, teamId, userId, instanceId, now]);

            return teamOf(tenantId, teamId);
        },
        removeTeamMember: async (tenantId, teamId, member) =>
        {
            const [userId, instanceId] = actorValues(member);

            await rows("delete from collab.team_member where tenant_id = $1 and team_id = $2 and (user_id = $3 or instance_id = $4)", [tenantId, teamId, userId, instanceId]);

            return teamOf(tenantId, teamId);
        },
        setTeamLead: async (tenantId, teamId, instanceId) =>
        {
            const changed = await rows<{ id: string }>(
                `update collab.team set lead_instance_id = $3
                 where tenant_id = $1 and id = $2 and ($3::uuid is null or exists (select 1 from collab.team_member where team_id = $2 and instance_id = $3)) returning id`,
                [tenantId, teamId, instanceId],
            );

            return changed.length === 0 ? undefined : teamOf(tenantId, teamId);
        },
        setTeamPurpose: async (tenantId, teamId, purpose) =>
        {
            const changed = await rows<{ id: string }>("update collab.team set purpose = $3 where tenant_id = $1 and id = $2 returning id", [tenantId, teamId, purpose]);

            return changed.length === 0 ? undefined : teamOf(tenantId, teamId);
        },
    };
};
