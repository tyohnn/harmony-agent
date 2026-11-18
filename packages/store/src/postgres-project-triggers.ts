import type { ProjectTrigger, ProjectTriggerKind, Store, TriggerSubscription } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 프로젝트 트리거(`os.project_trigger` · `os.project_trigger_run`, `20261118001000`, 앱 이벤트는 `20261118003000`).
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 줄의 에이전트가 그 프로젝트에 초대한 에이전트인지는 외래 키가 지키지만, 다른 조직의 프로젝트를
 *    적으면 외래 키가 막기 전에 `exists` 로 먼저 걸러 `undefined` 로 답한다.
 * ⚠ 비밀(`secret`)은 줄을 읽는 질의에 싣지 않는다(`COLUMNS`).
 * ⚠ 같은 줄의 같은 실행 번호는 기본 키가 한 번만 받는다(`on conflict do nothing`).
 */
interface TriggerRow
{
    id: string;
    tenant_id: string;
    project_id: string;
    agent_instance_id: string;
    kind: ProjectTriggerKind;
    message: string;
    cron: string | null;
    timezone: string | null;
    app_id: string | null;
    event_name: string | null;
    subscription: TriggerSubscription | null;
    enabled: boolean;
    from_template: boolean;
    created_at: Date;
    updated_at: Date;
}

const COLUMNS = "id, tenant_id, project_id, agent_instance_id, kind, message, cron, timezone, app_id, event_name, subscription, enabled, from_template, created_at, updated_at";

const toTrigger = (row: TriggerRow): ProjectTrigger => ({
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    instanceId: row.agent_instance_id,
    kind: row.kind,
    message: row.message,
    ...(row.cron === null ? {} : { cron: row.cron }),
    ...(row.timezone === null ? {} : { timezone: row.timezone }),
    ...(row.app_id === null ? {} : { appId: row.app_id }),
    ...(row.event_name === null ? {} : { eventName: row.event_name }),
    ...(row.subscription === null ? {} : { subscription: row.subscription }),
    enabled: row.enabled,
    fromTemplate: row.from_template,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

type TriggerMethods = "listProjectTriggers" | "getProjectTrigger" | "addProjectTriggers" | "updateProjectTrigger" | "getProjectTriggerSecret" | "setProjectTriggerSecret" | "setTriggerSubscription" | "claimTriggerRun";

export const postgresProjectTriggers = ({ rows, transaction }: Database): Pick<Store, TriggerMethods> => ({
    listProjectTriggers: async (tenantId, projectId) =>
        (await rows<TriggerRow>(`select ${COLUMNS} from os.project_trigger where tenant_id = $1 and ($2::uuid is null or project_id = $2) order by created_at, id`, [tenantId, projectId ?? null])).map(toTrigger),
    getProjectTrigger: async (tenantId, id) =>
    {
        const [row] = await rows<TriggerRow>(`select ${COLUMNS} from os.project_trigger where tenant_id = $1 and id = $2`, [tenantId, id]);

        return row === undefined ? undefined : toTrigger(row);
    },
    addProjectTriggers: async (tenantId, triggers) =>
    {
        const listed = JSON.stringify(triggers.map((row) => ({
            id: row.id,
            project_id: row.projectId,
            agent_instance_id: row.instanceId,
            kind: row.kind,
            message: row.message,
            cron: row.cron ?? null,
            timezone: row.timezone ?? null,
            app_id: row.appId ?? null,
            event_name: row.eventName ?? null,
            enabled: row.enabled,
            from_template: row.fromTemplate,
            created_at: row.createdAt,
        })));
        const recordset = `jsonb_to_recordset($2::jsonb) as r(id uuid, project_id uuid, agent_instance_id uuid, kind text, message text, cron text, timezone text, app_id text, event_name text, enabled boolean, from_template boolean, created_at timestamptz)`;

        const added = await transaction(async (client) =>
        {
            // ⚠ 하나라도 그 조직의 프로젝트에 초대한 에이전트의 줄이 아니면 하나도 더하지 않는다
            const seated = (await client.query<{ count: string }>(
                `select count(*) from ${recordset}
                 where exists (select 1 from os.project_invitee v where v.tenant_id = $1 and v.project_id = r.project_id and v.agent_instance_id = r.agent_instance_id)
                   and not exists (select 1 from os.project_trigger t where t.id = r.id)`,
                [tenantId, listed],
            )).rows[0];

            if (Number(seated?.count ?? 0) !== triggers.length)
            {
                return undefined;
            }

            return (await client.query<TriggerRow>(
                `insert into os.project_trigger (id, tenant_id, project_id, agent_instance_id, kind, message, cron, timezone, app_id, event_name, enabled, from_template, created_at, updated_at)
                 select r.id, $1, r.project_id, r.agent_instance_id, r.kind, r.message, r.cron, r.timezone, r.app_id, r.event_name, r.enabled, r.from_template, r.created_at, r.created_at from ${recordset}
                 returning ${COLUMNS}`,
                [tenantId, listed],
            )).rows;
        });

        // ⚠ 돌려주는 차례는 받은 차례다
        return added === undefined ? undefined : triggers.flatMap((row) => added.filter((each) => each.id === row.id).map(toTrigger));
    },
    updateProjectTrigger: async (tenantId, id, patch, now) =>
    {
        const [row] = await rows<TriggerRow>(
            `update os.project_trigger set enabled = coalesce($3, enabled), message = coalesce($4, message), cron = coalesce($5, cron), timezone = coalesce($6, timezone), updated_at = $7
             where tenant_id = $1 and id = $2 returning ${COLUMNS}`,
            [tenantId, id, patch.enabled ?? null, patch.message ?? null, patch.cron ?? null, patch.timezone ?? null, now],
        );

        return row === undefined ? undefined : toTrigger(row);
    },
    getProjectTriggerSecret: async (tenantId, id) =>
        (await rows<{ secret: string | null }>("select secret from os.project_trigger where tenant_id = $1 and id = $2", [tenantId, id]))[0]?.secret ?? undefined,
    setProjectTriggerSecret: async (tenantId, id, secret) =>
        (await rows("update os.project_trigger set secret = $3 where tenant_id = $1 and id = $2 and kind in ('webhook', 'app_event') returning id", [tenantId, id, secret])).length > 0,
    setTriggerSubscription: async (tenantId, id, subscription) =>
    {
        const [row] = await rows<TriggerRow>(`update os.project_trigger set subscription = $3 where tenant_id = $1 and id = $2 and kind = 'app_event' returning ${COLUMNS}`, [tenantId, id, subscription]);

        return row === undefined ? undefined : toTrigger(row);
    },
    claimTriggerRun: async (tenantId, run) =>
        (await rows(
            `insert into os.project_trigger_run (trigger_id, tenant_id, key, started_at)
             select id, tenant_id, $3, $4 from os.project_trigger where tenant_id = $1 and id = $2
             on conflict do nothing returning key`,
            [tenantId, run.triggerId, run.key, run.at],
        )).length > 0,
});
