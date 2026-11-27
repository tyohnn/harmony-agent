import type { ScheduledWorkflow, TriggeredRunStart, Workflow, WorkflowTriggerStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";
import { RUN_COLUMNS, toRun, type RunRow } from "./postgres-workflows";

/**
 * Postgres DB 의 워크플로 트리거(`os.workflow_hook`, 실행의 `trigger_key`, `20261127001000`).
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. `workflow_hook` 의 외래 키가 (workflow_id, tenant_id) 쌍을 가리켜 다른 조직의 워크플로에 비밀을 두지 못한다.
 * ⚠ 일정은 켜진 워크플로의 지금 버전(`w.version = v.version`)에서만 읽는다. 메모리 구현과 같은 규칙이다.
 * ⚠ 트리거의 실행은 워크플로 줄을 `for update` 로 잡은 트랜잭션에서 같은 번호 · 도는 실행의 수 · 켜짐을 보고 연다. 같은 워크플로로 동시에 와도 차례로 판정한다.
 *    같은 번호는 유일 색인(`workflow_run_trigger_key`)도 한 번 더 막는다.
 * ⚠ 처음 비밀은 `on conflict do nothing` 으로 넣고 다시 읽는다. 동시에 넣어도 먼저 들어간 하나가 비밀이다.
 */
interface ScheduledRow
{
    id: string;
    tenant_id: string;
    project_id: string;
    name: string;
    version: number;
    enabled: boolean;
    created_at: Date;
    updated_at: Date;
    triggers: ReadonlyArray<ScheduledWorkflow["schedules"][number] | { readonly kind: "webhook" | "app_event" }>;
}

const toWorkflow = (row: ScheduledRow): Workflow => ({
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    name: row.name,
    version: row.version,
    enabled: row.enabled,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

export const postgresWorkflowTriggers = ({ rows, transaction }: Database): WorkflowTriggerStore => ({
    listScheduledWorkflows: async (tenantId) =>
        (await rows<ScheduledRow>(
            `select w.id, w.tenant_id, w.project_id, w.name, w.version, w.enabled, w.created_at, w.updated_at, v.triggers
             from os.workflow w
             join os.workflow_version v on v.tenant_id = w.tenant_id and v.workflow_id = w.id and v.version = w.version
             where w.tenant_id = $1 and w.enabled and v.triggers @> '[{"kind":"schedule"}]'::jsonb
             order by w.id`,
            [tenantId],
        )).map((row) => ({
            workflow: toWorkflow(row),
            schedules: row.triggers.flatMap((trigger) => (trigger.kind === "schedule" ? [trigger] : [])),
        })),
    startTriggeredWorkflowRun: async (tenantId, run) =>
        transaction(async (client): Promise<TriggeredRunStart> =>
        {
            const [workflow] = (await client.query<{ enabled: boolean }>("select enabled from os.workflow where tenant_id = $1 and id = $2 for update", [tenantId, run.workflowId])).rows;

            if (workflow === undefined)
            {
                return { kind: "missing" };
            }

            if (!workflow.enabled)
            {
                return { kind: "disabled" };
            }

            const repeated = await client.query("select 1 from os.workflow_run where tenant_id = $1 and (id = $3 or (workflow_id = $2 and trigger_key = $4))", [tenantId, run.workflowId, run.id, run.triggerKey]);

            if ((repeated.rowCount ?? 0) > 0)
            {
                return { kind: "duplicate" };
            }

            const [running] = (await client.query<{ count: number }>("select count(*)::int as count from os.workflow_run where tenant_id = $1 and workflow_id = $2 and status = 'running'", [tenantId, run.workflowId])).rows;

            if ((running?.count ?? 0) >= run.maxRunning)
            {
                return { kind: "busy" };
            }

            const [row] = (await client.query<RunRow>(
                `insert into os.workflow_run (id, tenant_id, workflow_id, version, started_by, input, trigger_key, status, started_at)
                 select $3, w.tenant_id, w.id, w.version, $4, $5::jsonb, $6, 'running', $7 from os.workflow w where w.tenant_id = $1 and w.id = $2
                 on conflict do nothing
                 returning ${RUN_COLUMNS}`,
                [tenantId, run.workflowId, run.id, run.startedBy, JSON.stringify(run.input), run.triggerKey, run.now],
            )).rows;

            return row === undefined ? { kind: "duplicate" } : { kind: "ok", run: toRun(row) };
        }),
    getWorkflowHookSecret: async (tenantId, workflowId) =>
    {
        const [row] = await rows<{ secret: string }>("select secret from os.workflow_hook where tenant_id = $1 and workflow_id = $2", [tenantId, workflowId]);

        return row?.secret;
    },
    ensureWorkflowHookSecret: async (tenantId, workflowId, candidate, now) =>
    {
        await rows(
            `insert into os.workflow_hook (workflow_id, tenant_id, secret, created_at, updated_at)
             select w.id, w.tenant_id, $3, $4, $4 from os.workflow w where w.tenant_id = $1 and w.id = $2
             on conflict (workflow_id) do nothing`,
            [tenantId, workflowId, candidate, now],
        );
        const [row] = await rows<{ secret: string }>("select secret from os.workflow_hook where tenant_id = $1 and workflow_id = $2", [tenantId, workflowId]);

        return row?.secret;
    },
    setWorkflowHookSecret: async (tenantId, workflowId, secret, now) =>
        (await rows(
            `insert into os.workflow_hook (workflow_id, tenant_id, secret, created_at, updated_at)
             select w.id, w.tenant_id, $3, $4, $4 from os.workflow w where w.tenant_id = $1 and w.id = $2
             on conflict (workflow_id) do update set secret = excluded.secret, updated_at = excluded.updated_at
             returning workflow_id`,
            [tenantId, workflowId, secret, now],
        )).length > 0,
});
