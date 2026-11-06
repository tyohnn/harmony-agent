import { pickSlug, type ChannelVisibility, type Member, type Store, type Team } from "@os-playground/agents";

import { actorValues, IN_TENANT, iso, isoText, toActor, type ActorColumns, type Database } from "./postgres-db";

/**
 * Postgres 장부의 조직의 사람(`os.member`)과 팀(`os.team` · `os.team_member`, 10단계).
 *
 * ⚠ 슬러그는 만들 때 이름과 팀 번호로 한 번 짓는다(`pickSlug`). 번호의 앞자리까지 같은 슬러그가 있을 때만 꼬리를 늘린다. `(tenant_id, slug)` 의 유일 제약이 겹침을 막는다.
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
    slug: string;
    lead_instance_id: string | null;
    visibility: ChannelVisibility;
    purpose: string | null;
    created_at: Date;
    members: Array<ActorColumns & { joined_at: string }>;
}

const TEAM_QUERY = `
    select t.id, t.tenant_id, t.name, t.slug, t.lead_instance_id, t.visibility, t.purpose, t.created_at,
           coalesce((select json_agg(json_build_object('user_id', m.user_id, 'instance_id', m.instance_id, 'joined_at', m.joined_at) order by m.joined_at)
                     from os.team_member m where m.team_id = t.id), '[]') as members
    from os.team t
    where t.tenant_id = $1 and ($2::uuid is null or t.id = $2)
    order by t.created_at`;

export const toMember = (row: MemberRow): Member => ({ tenantId: row.tenant_id, userId: row.user_id, role: row.role, ...(row.name === null ? {} : { name: row.name }) });

const toTeam = (row: TeamRow): Team => ({
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    slug: row.slug,
    createdAt: iso(row.created_at),
    members: row.members.map((member) => ({ ...toActor(member), joinedAt: isoText(member.joined_at) })),
    visibility: row.visibility,
    ...(row.purpose === null ? {} : { purpose: row.purpose }),
    ...(row.lead_instance_id === null ? {} : { leadInstanceId: row.lead_instance_id }),
});

/** 동시에 만든 팀과 슬러그가 겹칠 때 다시 고르는 횟수의 상한 */
const SLUG_ATTEMPTS = 5;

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
                `insert into os.member (tenant_id, user_id, role, name) values ($1, $2, $3, $4)
                 on conflict (tenant_id, user_id) do update set role = excluded.role, name = excluded.name, removed_at = null returning *`,
                [tenantId, member.userId, member.role, member.name ?? null],
            );

            return row === undefined ? { ...member, tenantId } : toMember(row);
        },
        listMembers: async (tenantId) => (await rows<MemberRow>("select * from os.member where tenant_id = $1 and removed_at is null order by user_id", [tenantId])).map(toMember),

        createTeam: async (tenantId, team) =>
        {
            const visibility = team.visibility ?? "public";

            // ⚠ 번호의 앞자리까지 같은 팀을 함께 만들면 같은 슬러그를 고를 수 있다. 유일 제약에 걸린 쪽은 넣지 않고(`do nothing`) 다시 고른다
            for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt += 1)
            {
                const taken = await rows<{ slug: string }>("select slug from os.team where tenant_id = $1", [tenantId]);
                const slug = pickSlug(team.name, team.id, taken.map((row) => row.slug));
                const inserted = await rows<{ id: string }>(
                    `insert into os.team (id, tenant_id, name, slug, visibility, purpose, created_at) values ($1, $2, $3, $4, $5, $6, $7)
                     on conflict (tenant_id, slug) do nothing returning id`,
                    [team.id, tenantId, team.name, slug, visibility, team.purpose ?? null, team.createdAt],
                );

                if (inserted.length > 0)
                {
                    return { ...team, tenantId, slug, members: [], visibility };
                }
            }

            throw new Error(`팀의 슬러그를 고르지 못했어요: ${team.name}`);
        },
        getTeam: teamOf,
        listTeams: async (tenantId) => (await rows<TeamRow>(TEAM_QUERY, [tenantId, null])).map(toTeam),
        addTeamMember: async (tenantId, teamId, member, now) =>
        {
            const [userId, instanceId] = actorValues(member);
            const allowed = await rows(`select 1 from os.team where tenant_id = $1 and id = $2 and ${IN_TENANT("$3", "$4")}`, [tenantId, teamId, userId, instanceId]);

            if (allowed.length === 0)
            {
                return undefined;
            }

            await rows("insert into os.team_member (team_id, tenant_id, user_id, instance_id, joined_at) values ($2, $1, $3, $4, $5) on conflict do nothing", [tenantId, teamId, userId, instanceId, now]);

            return teamOf(tenantId, teamId);
        },
        removeTeamMember: async (tenantId, teamId, member) =>
        {
            const [userId, instanceId] = actorValues(member);

            await rows("delete from os.team_member where tenant_id = $1 and team_id = $2 and (user_id = $3 or instance_id = $4)", [tenantId, teamId, userId, instanceId]);

            return teamOf(tenantId, teamId);
        },
        setTeamLead: async (tenantId, teamId, instanceId) =>
        {
            const changed = await rows<{ id: string }>(
                `update os.team set lead_instance_id = $3
                 where tenant_id = $1 and id = $2 and ($3::uuid is null or exists (select 1 from os.team_member where team_id = $2 and instance_id = $3)) returning id`,
                [tenantId, teamId, instanceId],
            );

            return changed.length === 0 ? undefined : teamOf(tenantId, teamId);
        },
        setTeamPurpose: async (tenantId, teamId, purpose) =>
        {
            const changed = await rows<{ id: string }>("update os.team set purpose = $3 where tenant_id = $1 and id = $2 returning id", [tenantId, teamId, purpose]);

            return changed.length === 0 ? undefined : teamOf(tenantId, teamId);
        },
    };
};
