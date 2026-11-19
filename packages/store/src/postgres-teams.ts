import { randomUUID } from "node:crypto";

import { EVERYONE_TEAM_NAME, pickSlug, type ChannelVisibility, type Member, type Store, type Team } from "@os-playground/agents";

import { actorValues, IN_TENANT, iso, isoText, toActor, type ActorColumns, type Database } from "./postgres-db";

/**
 * Postgres DB 의 조직의 사람(`os.member`)과 팀(`os.team` · `os.team_member`, 10단계).
 *
 * ⚠ 슬러그는 만들 때 이름과 팀 번호로 한 번 짓는다(`pickSlug`). 번호의 앞자리까지 같은 슬러그가 있을 때만 꼬리를 늘린다. `(tenant_id, slug)` 의 유일 제약이 겹침을 막는다.
 * ⚠ 팀장 칸은 그 팀의 에이전트 팀원 행을 가리키는 외래 키다. 팀원에서 빠지면 표가 팀장 칸을 비운다(`on delete set null`).
 *    팀원이 아닌 에이전트를 팀장으로 적는 일은 외래 키가 막기 전에 `exists` 로 먼저 걸러 `undefined` 로 답한다.
 * ⚠ 조직을 세울 때와 사람을 세울 때 「전체」 팀을 세우고 조직의 사람을 모두 넣는다(`ensureEveryone`). 「전체」 팀에서 사람을 빼는 일은
 *    질의가 먼저 거르고, 놓쳐도 표의 트리거가 막는다(`20261106008000_everyone_team.sql`).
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
    lead_agent_instance_id: string | null;
    visibility: ChannelVisibility;
    purpose: string | null;
    everyone: boolean;
    created_at: Date;
    members: Array<ActorColumns & { joined_at: string }>;
}

const TEAM_QUERY = `
    select t.id, t.tenant_id, t.name, t.slug, t.lead_agent_instance_id, t.visibility, t.purpose, t.everyone, t.created_at,
           coalesce((select json_agg(json_build_object('user_id', m.user_id, 'agent_instance_id', m.agent_instance_id, 'joined_at', m.joined_at) order by m.joined_at)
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
    ...(row.everyone ? { everyone: true as const } : {}),
    ...(row.lead_agent_instance_id === null ? {} : { leadInstanceId: row.lead_agent_instance_id }),
});

/** 동시에 만든 팀과 슬러그가 겹칠 때 다시 선택하는 횟수의 상한 */
const SLUG_ATTEMPTS = 5;

export type TeamLedger = Pick<Store, "ensureMember" | "listMembers" | "createTeam" | "getTeam" | "listTeams" | "addTeamMember" | "removeTeamMember" | "setTeamLead" | "setTeamPurpose"> & {
    /** 그 조직의 「전체」 팀을 세우고 조직의 사람을 모두 넣는다. 이미 있으면 빠진 사람만 더한다. DB 의 `ensureTenant` 가 호출한다 */
    readonly ensureEveryone: (tenantId: string, now?: string, userId?: string) => Promise<void>;
};

export const postgresTeams = ({ rows }: Database): TeamLedger =>
{
    /**
     * `userId` 를 주면 그 사람만 넣는다(`ensureMember`). 주지 않으면 조직의 사람을 모두 넣는다(`ensureTenant`).
     *
     * ⚠ 사람의 행을 `for share` 로 잡는다. 조직에서 빼는 트랜잭션(`removeMember`)이 먼저 `removed_at` 을 적으므로, 함께 실행되면 그 커밋을 기다려
     *    뺀 사람을 거른다. 잡지 않으면 빠진 행을 다시 넣어 조직에서 뺀 사람이 「전체」 팀에 남는다.
     */
    const ensureEveryone = async (tenantId: string, now?: string, userId?: string): Promise<void> =>
    {
        // ⚠ 둘이 함께 세우면 한쪽은 `team_everyone_unique` 에 걸려 넣지 않는다(`do nothing`). 슬러그가 겹쳤을 때만 다시 선택한다
        for (let attempt = 0; ; attempt += 1)
        {
            const taken = await rows<{ slug: string; everyone: boolean }>("select slug, everyone from os.team where tenant_id = $1", [tenantId]);

            if (taken.some((row) => row.everyone))
            {
                break;
            }

            if (attempt === SLUG_ATTEMPTS)
            {
                throw new Error(`「전체」 팀의 슬러그를 선택하지 못했어요: ${tenantId}`);
            }

            const id = randomUUID();

            await rows(
                `insert into os.team (id, tenant_id, name, slug, visibility, everyone, created_at) values ($1, $2, $3, $4, 'public', true, coalesce($5::timestamptz, now()))
                 on conflict do nothing`,
                [id, tenantId, EVERYONE_TEAM_NAME, pickSlug(EVERYONE_TEAM_NAME, id, taken.map((row) => row.slug)), now ?? null],
            );
        }

        await rows(
            `insert into os.team_member (team_id, tenant_id, user_id, agent_instance_id, joined_at)
             select t.id, m.tenant_id, m.user_id, null, coalesce($2::timestamptz, now()) from os.member m join os.team t on t.tenant_id = m.tenant_id and t.everyone
             where m.tenant_id = $1 and m.removed_at is null and ($3::uuid is null or m.user_id = $3)
             for share of m
             on conflict do nothing`,
            [tenantId, now ?? null, userId ?? null],
        );
    };

    const teamOf = async (tenantId: string, id: string): Promise<Team | undefined> =>
    {
        const [row] = await rows<TeamRow>(TEAM_QUERY, [tenantId, id]);

        return row === undefined ? undefined : toTeam(row);
    };

    return {
        ensureEveryone,
        ensureMember: async (tenantId, member, now) =>
        {
            const [row] = await rows<MemberRow>(
                `insert into os.member (tenant_id, user_id, role, name) values ($1, $2, $3, $4)
                 on conflict (tenant_id, user_id) do update set role = excluded.role, name = excluded.name, removed_at = null returning *`,
                [tenantId, member.userId, member.role, member.name ?? null],
            );

            await ensureEveryone(tenantId, now, member.userId);

            return row === undefined ? { ...member, tenantId } : toMember(row);
        },
        listMembers: async (tenantId) => (await rows<MemberRow>("select * from os.member where tenant_id = $1 and removed_at is null order by user_id", [tenantId])).map(toMember),

        createTeam: async (tenantId, team) =>
        {
            const visibility = team.visibility ?? "public";

            // ⚠ 번호의 앞자리까지 같은 팀을 함께 만들면 같은 슬러그를 선택할 수 있다. 유일 제약에 걸린 쪽은 넣지 않고(`do nothing`) 다시 선택한다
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

            throw new Error(`팀의 슬러그를 선택하지 못했어요: ${team.name}`);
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

            await rows("insert into os.team_member (team_id, tenant_id, user_id, agent_instance_id, joined_at) values ($2, $1, $3, $4, $5) on conflict do nothing", [tenantId, teamId, userId, instanceId, now]);

            return teamOf(tenantId, teamId);
        },
        removeTeamMember: async (tenantId, teamId, member) =>
        {
            const [userId, instanceId] = actorValues(member);

            // 「전체」 팀의 사람은 빼지 않는다(`teamRemoval`). 놓쳐도 표의 트리거가 막는다
            await rows(
                `delete from os.team_member m where m.tenant_id = $1 and m.team_id = $2 and (m.user_id = $3 or m.agent_instance_id = $4)
                 and not (m.user_id is not null and exists (select 1 from os.team t where t.id = m.team_id and t.everyone))`,
                [tenantId, teamId, userId, instanceId],
            );

            return teamOf(tenantId, teamId);
        },
        setTeamLead: async (tenantId, teamId, instanceId) =>
        {
            const changed = await rows<{ id: string }>(
                `update os.team set lead_agent_instance_id = $3
                 where tenant_id = $1 and id = $2 and ($3::uuid is null or exists (select 1 from os.team_member where team_id = $2 and agent_instance_id = $3)) returning id`,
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
