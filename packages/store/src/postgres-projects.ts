import type { ChannelVisibility, Project } from "@os-playground/collab";
import type { Store } from "@os-playground/ledger";
import type { Actor } from "@os-playground/org";

import { actorValues, IN_TENANT, iso, isoText, toActor, type ActorColumns, type Database } from "./postgres-db";

/**
 * Postgres 장부의 프로젝트와 코디네이터에게 한 말(`collab.project` · `collab.project_message`), 그리고 참여한 팀(`collab.project_team`) ·
 * 따로 초대한 이(`collab.project_invitee`) · 연 팀 · 진행 담당(10단계).
 *
 * ⚠ 프로젝트 하나를 질의 하나로 읽는다. 팀 · 초대 · 말은 `json_agg` 로 함께 싣는다.
 * ⚠ 조직 밖의 이(다른 테넌트의 팀 · 사람 · 에이전트)는 외래 키가 막기 전에 `exists` 로 먼저 걸러 `undefined` 로 답한다.
 */
interface ProjectRow extends ProjectCoordinator
{
    id: string;
    tenant_id: string;
    name: string;
    pinned: boolean;
    visibility: ChannelVisibility;
    purpose: string | null;
    created_at: Date;
    origin_team_id: string | null;
    team_ids: Array<string>;
    invitees: Array<ActorColumns & { invited_at: string }>;
    messages: Array<{ text: string; thread_id: string; at: string }>;
}

interface ProjectCoordinator
{
    coordinator_user_id: string | null;
    coordinator_instance_id: string | null;
}

const PROJECT_QUERY = `
    select p.id, p.tenant_id, p.name, p.pinned, p.visibility, p.purpose, p.created_at, p.origin_team_id, p.coordinator_user_id, p.coordinator_instance_id,
           coalesce((select json_agg(t.team_id order by t.ordinal) from collab.project_team t where t.project_id = p.id), '[]') as team_ids,
           coalesce((select json_agg(json_build_object('user_id', i.user_id, 'instance_id', i.instance_id, 'invited_at', i.invited_at) order by i.invited_at)
                     from collab.project_invitee i where i.project_id = p.id), '[]') as invitees,
           coalesce((select json_agg(json_build_object('text', m.text, 'thread_id', m.thread_id, 'at', m.at) order by m.seq)
                     from collab.project_message m where m.project_id = p.id), '[]') as messages
    from collab.project p
    where p.tenant_id = $1 and ($2::uuid is null or p.id = $2)
    order by p.created_at desc`;

const toCoordinator = (row: ProjectCoordinator): Actor | undefined =>
    row.coordinator_user_id === null && row.coordinator_instance_id === null ? undefined : toActor({ user_id: row.coordinator_user_id, instance_id: row.coordinator_instance_id });

const toProject = (row: ProjectRow): Project =>
{
    const coordinator = toCoordinator(row);

    return {
        id: row.id,
        tenantId: row.tenant_id,
        name: row.name,
        pinned: row.pinned,
        createdAt: iso(row.created_at),
        messages: row.messages.map((message) => ({ text: message.text, threadId: message.thread_id, at: isoText(message.at) })),
        teamIds: row.team_ids,
        invitees: row.invitees.map((invitee) => ({ ...toActor(invitee), invitedAt: isoText(invitee.invited_at) })),
        visibility: row.visibility,
        ...(row.purpose === null ? {} : { purpose: row.purpose }),
        ...(row.origin_team_id === null ? {} : { originTeamId: row.origin_team_id }),
        ...(coordinator === undefined ? {} : { coordinator }),
    };
};

export type ProjectLedger = Pick<Store, "createProject" | "getProject" | "listProjects" | "updateProject" | "addProjectMessage" | "inviteToProject" | "setProjectCoordinator">;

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
            const [coordinatorUser, coordinatorInstance] = actorValues(project.coordinator);

            if (project.originTeamId !== undefined && !teamIds.includes(project.originTeamId))
            {
                return undefined;
            }

            const created = await transaction(async (client) =>
            {
                const teams = (await client.query<{ count: string }>("select count(*) from collab.team where tenant_id = $1 and id = any($2::uuid[])", [tenantId, teamIds])).rows[0];
                const coordinatorHere = project.coordinator === undefined
                    || (await client.query(`select 1 where ${IN_TENANT("$2", "$3")}`, [tenantId, coordinatorUser, coordinatorInstance])).rowCount === 1;

                if (Number(teams?.count ?? 0) !== teamIds.length || !coordinatorHere)
                {
                    return false;
                }

                await client.query(
                    `insert into collab.project (id, tenant_id, name, pinned, created_at, origin_team_id, coordinator_user_id, coordinator_instance_id, visibility, purpose)
                     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                    [project.id, tenantId, project.name, project.pinned, project.createdAt, project.originTeamId ?? null, coordinatorUser, coordinatorInstance, project.visibility ?? "public", project.purpose ?? null],
                );
                await client.query(
                    `insert into collab.project_team (project_id, team_id, tenant_id, ordinal, joined_at)
                     select $1, team_id, $2, ordinal - 1, $4 from unnest($3::uuid[]) with ordinality as listed (team_id, ordinal)`,
                    [project.id, tenantId, teamIds, project.createdAt],
                );

                return true;
            });

            return created ? projectOf(tenantId, project.id) : undefined;
        },
        getProject: projectOf,
        listProjects: async (tenantId) => (await rows<ProjectRow>(PROJECT_QUERY, [tenantId, null])).map(toProject),
        updateProject: async (tenantId, id, patch) =>
        {
            const changed = await rows<{ id: string }>(
                "update collab.project set name = coalesce($3, name), pinned = coalesce($4, pinned), purpose = coalesce($5, purpose) where tenant_id = $1 and id = $2 returning id",
                [tenantId, id, patch.name ?? null, patch.pinned ?? null, patch.purpose ?? null],
            );

            return changed.length === 0 ? undefined : projectOf(tenantId, id);
        },
        addProjectMessage: async (tenantId, projectId, message) =>
        {
            const added = await rows<{ project_id: string }>(
                "insert into collab.project_message (project_id, tenant_id, text, thread_id, at) select id, tenant_id, $3, $4, $5 from collab.project where tenant_id = $1 and id = $2 returning project_id",
                [tenantId, projectId, message.text, message.threadId, message.at],
            );

            return added.length === 0 ? undefined : projectOf(tenantId, projectId);
        },
        inviteToProject: async (tenantId, projectId, invitee, now) =>
        {
            const [userId, instanceId] = actorValues(invitee);
            const allowed = await rows(`select 1 from collab.project where tenant_id = $1 and id = $2 and ${IN_TENANT("$3", "$4")}`, [tenantId, projectId, userId, instanceId]);

            if (allowed.length === 0)
            {
                return undefined;
            }

            await rows("insert into collab.project_invitee (project_id, tenant_id, user_id, instance_id, invited_at) values ($2, $1, $3, $4, $5) on conflict do nothing", [tenantId, projectId, userId, instanceId, now]);

            return projectOf(tenantId, projectId);
        },
        setProjectCoordinator: async (tenantId, projectId, coordinator) =>
        {
            const [userId, instanceId] = actorValues(coordinator);
            const changed = await rows<{ id: string }>(
                `update collab.project set coordinator_user_id = $3, coordinator_instance_id = $4
                 where tenant_id = $1 and id = $2 and (($3::uuid is null and $4::uuid is null) or ${IN_TENANT("$3", "$4")}) returning id`,
                [tenantId, projectId, userId, instanceId],
            );

            return changed.length === 0 ? undefined : projectOf(tenantId, projectId);
        },
    };
};
