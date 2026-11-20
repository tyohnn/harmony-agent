import type { ChannelVisibility, Project, Store } from "@os-playground/agents";

import { actorValues, IN_TENANT, iso, isoText, toActor, type ActorColumns, type Database } from "./postgres-db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Postgres DB 의 프로젝트와 코디네이터에게 한 말(`os.project` · `os.project_message`), 그리고 참여한 팀(`os.project_team`) ·
 * 따로 초대한 이(`os.project_invitee`) · 연 팀 · 코디네이터(10단계).
 *
 * ⚠ 코디네이터는 고용한 에이전트 하나이고 칸은 비지 않는다(`coordinator_agent_instance_id`, 20261106001000). 사람은 맡지 못한다.
 * ⚠ 프로젝트 하나를 질의 하나로 읽는다. 팀 · 초대 · 말은 `json_agg` 로 함께 싣는다.
 * ⚠ 조직 밖의 이(다른 테넌트의 팀 · 사람 · 에이전트)는 외래 키가 막기 전에 `exists` 로 먼저 걸러 `undefined` 로 답한다.
 */
interface ProjectRow
{
    id: string;
    tenant_id: string;
    name: string;
    pinned: boolean;
    visibility: ChannelVisibility;
    purpose: string | null;
    rules: Array<string> | null;
    created_at: Date;
    created_by: string;
    is_default: boolean;
    origin_team_id: string | null;
    coordinator_agent_instance_id: string;
    team_ids: Array<string>;
    invitees: Array<ActorColumns & { invited_at: string }>;
    messages: Array<{ text: string; thread_id: string; at: string }>;
}

const PROJECT_QUERY = `
    select p.id, p.tenant_id, p.name, p.pinned, p.visibility, p.purpose, p.rules, p.created_at, p.created_by, p.is_default, p.origin_team_id, p.coordinator_agent_instance_id,
           coalesce((select json_agg(t.team_id order by t.ordinal) from os.project_team t where t.project_id = p.id), '[]') as team_ids,
           coalesce((select json_agg(json_build_object('user_id', i.user_id, 'agent_instance_id', i.agent_instance_id, 'invited_at', i.invited_at) order by i.invited_at)
                     from os.project_invitee i where i.project_id = p.id), '[]') as invitees,
           coalesce((select json_agg(json_build_object('text', m.text, 'thread_id', m.thread_id, 'at', m.at) order by m.seq)
                     from os.project_message m where m.project_id = p.id), '[]') as messages
    from os.project p
    where p.tenant_id = $1 and ($2::uuid is null or p.id = $2)
    order by p.created_at desc`;

/** 그 테넌트가 고용한 에이전트인지 묻는 조건. `$1` 이 테넌트다 */
const INSTANCE_IN_TENANT = (instance: string): string => `exists (select 1 from os.agent_instance where tenant_id = $1 and id = ${instance}::uuid)`;

const toProject = (row: ProjectRow): Project => ({
        id: row.id,
        tenantId: row.tenant_id,
        name: row.name,
        pinned: row.pinned,
        createdAt: iso(row.created_at),
        createdBy: row.created_by,
        ...(row.is_default ? { isDefault: true } : {}),
        messages: row.messages.map((message) => ({ text: message.text, threadId: message.thread_id, at: isoText(message.at) })),
        teamIds: row.team_ids,
        invitees: row.invitees.map((invitee) => ({ ...toActor(invitee), invitedAt: isoText(invitee.invited_at) })),
        visibility: row.visibility,
        ...(row.purpose === null ? {} : { purpose: row.purpose }),
        ...(row.rules === null ? {} : { rules: row.rules }),
        ...(row.origin_team_id === null ? {} : { originTeamId: row.origin_team_id }),
        coordinator: { type: "instance", instanceId: row.coordinator_agent_instance_id },
});

export type ProjectLedger = Pick<Store, "createProject" | "ensureDefaultProject" | "getProject" | "listProjects" | "updateProject" | "addProjectMessage" | "inviteToProject" | "setProjectCoordinator" | "removeFromProject">;

export const postgresProjects = ({ rows, transaction }: Database): ProjectLedger =>
{
    const projectOf = async (tenantId: string, id: string): Promise<Project | undefined> =>
    {
        const [row] = await rows<ProjectRow>(PROJECT_QUERY, [tenantId, id]);

        return row === undefined ? undefined : toProject(row);
    };

    return {
        createProject: async (tenantId, project) =>
        {
            const teamIds = [...new Set(project.teamIds ?? [])];

            if (project.originTeamId !== undefined && !teamIds.includes(project.originTeamId))
            {
                return undefined;
            }

            const created = await transaction(async (client) =>
            {
                const teams = (await client.query<{ count: string }>("select count(*) from os.team where tenant_id = $1 and id = any($2::uuid[])", [tenantId, teamIds])).rows[0];
                const coordinatorHere = (await client.query(`select 1 where ${INSTANCE_IN_TENANT("$2")}`, [tenantId, project.coordinator.instanceId])).rowCount === 1;
                // ⚠ 만든 사람은 그 조직의 뺀 적 없는 사람이어야 한다. uuid 꼴이 아니면 묻지 않고 거절한다
                const makerHere = UUID.test(project.createdBy) && (await client.query("select 1 from os.member where tenant_id = $1 and user_id = $2 and removed_at is null", [tenantId, project.createdBy])).rowCount === 1;

                if (Number(teams?.count ?? 0) !== teamIds.length || !coordinatorHere || !makerHere)
                {
                    return false;
                }

                await client.query(
                    `insert into os.project (id, tenant_id, name, pinned, created_at, origin_team_id, coordinator_agent_instance_id, visibility, purpose, created_by)
                     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                    [project.id, tenantId, project.name, project.pinned, project.createdAt, project.originTeamId ?? null, project.coordinator.instanceId, project.visibility ?? "public", project.purpose ?? null, project.createdBy],
                );
                await client.query(
                    `insert into os.project_team (project_id, team_id, tenant_id, ordinal, joined_at)
                     select $1, team_id, $2, ordinal - 1, $4 from unnest($3::uuid[]) with ordinality as listed (team_id, ordinal)`,
                    [project.id, tenantId, teamIds, project.createdAt],
                );

                return true;
            });

            return created ? projectOf(tenantId, project.id) : undefined;
        },
        ensureDefaultProject: async (tenantId, project) =>
        {
            const existing = async (): Promise<Project | undefined> =>
            {
                const [row] = await rows<{ id: string }>("select id from os.project where tenant_id = $1 and created_by = $2::uuid and is_default", [tenantId, project.createdBy]);

                return row === undefined ? undefined : projectOf(tenantId, row.id);
            };

            // ⚠ 만든 사람은 그 조직의 뺀 적 없는 사람이어야 한다. uuid 꼴이 아니면 묻지 않고 거절한다
            if (!UUID.test(project.createdBy))
            {
                return undefined;
            }

            const found = await existing();

            if (found !== undefined)
            {
                return found;
            }

            // ⚠ 둘이 함께 세우면 부분 유일 색인(project_default_unique)이 하나만 받고, 진 쪽은 아무것도 넣지 않고 이긴 쪽의 줄을 읽는다
            await rows(
                `insert into os.project (id, tenant_id, name, pinned, created_at, coordinator_agent_instance_id, visibility, purpose, created_by, is_default)
                 select $1, $2, $3, $4, $5, $6, $7, $8, $9, true
                 where exists (select 1 from os.agent_instance where tenant_id = $2 and id = $6::uuid)
                   and exists (select 1 from os.member where tenant_id = $2 and user_id = $9 and removed_at is null)
                 on conflict do nothing`,
                [project.id, tenantId, project.name, project.pinned, project.createdAt, project.coordinator.instanceId, project.visibility ?? "public", project.purpose ?? null, project.createdBy],
            );

            return existing();
        },
        getProject: projectOf,
        listProjects: async (tenantId) => (await rows<ProjectRow>(PROJECT_QUERY, [tenantId, null])).map(toProject),
        updateProject: async (tenantId, id, patch) =>
        {
            const changed = await rows<{ id: string }>(
                "update os.project set name = coalesce($3, name), pinned = coalesce($4, pinned), purpose = coalesce($5, purpose), rules = coalesce($6::text[], rules) where tenant_id = $1 and id = $2 returning id",
                [tenantId, id, patch.name ?? null, patch.pinned ?? null, patch.purpose ?? null, patch.rules === undefined ? null : [...patch.rules]],
            );

            return changed.length === 0 ? undefined : projectOf(tenantId, id);
        },
        addProjectMessage: async (tenantId, projectId, message) =>
        {
            const added = await rows<{ project_id: string }>(
                "insert into os.project_message (project_id, tenant_id, text, thread_id, at) select id, tenant_id, $3, $4, $5 from os.project where tenant_id = $1 and id = $2 returning project_id",
                [tenantId, projectId, message.text, message.threadId, message.at],
            );

            return added.length === 0 ? undefined : projectOf(tenantId, projectId);
        },
        inviteToProject: async (tenantId, projectId, invitee, now) =>
        {
            const [userId, instanceId] = actorValues(invitee);
            const allowed = await rows(`select 1 from os.project where tenant_id = $1 and id = $2 and ${IN_TENANT("$3", "$4")}`, [tenantId, projectId, userId, instanceId]);

            if (allowed.length === 0)
            {
                return undefined;
            }

            await rows("insert into os.project_invitee (project_id, tenant_id, user_id, agent_instance_id, invited_at) values ($2, $1, $3, $4, $5) on conflict do nothing", [tenantId, projectId, userId, instanceId, now]);

            return projectOf(tenantId, projectId);
        },
        setProjectCoordinator: async (tenantId, projectId, coordinator) =>
        {
            const changed = await rows<{ id: string }>(
                `update os.project set coordinator_agent_instance_id = $3 where tenant_id = $1 and id = $2 and ${INSTANCE_IN_TENANT("$3")} returning id`,
                [tenantId, projectId, coordinator.instanceId],
            );

            return changed.length === 0 ? undefined : projectOf(tenantId, projectId);
        },
        removeFromProject: async (tenantId, projectId, agent) =>
        {
            // ⚠ 그 에이전트의 트리거 줄과 실행 기록은 외래 키(`project_trigger` → `project_invitee`)의 cascade 가 함께 지운다
            await rows("delete from os.project_invitee where tenant_id = $1 and project_id = $2 and agent_instance_id = $3", [tenantId, projectId, agent.instanceId]);

            return projectOf(tenantId, projectId);
        },
    };
};
