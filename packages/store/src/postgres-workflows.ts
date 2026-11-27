import type { Workflow, WorkflowRun, WorkflowRunStarter, WorkflowRunStatus, WorkflowStep, WorkflowStore, WorkflowSummary, WorkflowVersion } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

type Json = WorkflowRun["input"];

/**
 * Postgres DB 의 워크플로(`os.workflow` · `workflow_version` · `workflow_run` · `workflow_step`, `20261126000000`).
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 외래 키가 (id, tenant_id) 쌍을 가리켜 다른 조직의 줄을 가리키지 못한다.
 * ⚠ 올리기는 (조직, 프로젝트, 이름)의 upsert 한 문장으로 버전을 늘린다. 한 문장이라 같은 이름을 동시에 두 번 올려도 버전이 겹치지 않는다.
 * ⚠ 실행을 여는 insert 는 같은 문장에서 켜짐을 본다. 켜짐을 읽고 여는 사이에 꺼도 꺼진 워크플로의 실행이 열리지 않는다.
 * ⚠ 이름 차례는 `collate "C"` 다. 메모리 구현의 글자 비교와 같은 차례다.
 */
interface WorkflowRow
{
    id: string;
    tenant_id: string;
    project_id: string;
    name: string;
    version: number;
    enabled: boolean;
    created_at: Date;
    updated_at: Date;
}

interface VersionRow
{
    workflow_id: string;
    tenant_id: string;
    version: number;
    source: string;
    triggers: WorkflowVersion["triggers"];
    apps: ReadonlyArray<string>;
    deployed_by: string | null;
    created_at: Date;
}

interface RunRow
{
    id: string;
    tenant_id: string;
    workflow_id: string;
    version: number;
    started_by: WorkflowRunStarter;
    input: Json;
    trigger_key: string | null;
    status: WorkflowRunStatus;
    started_at: Date;
    ended_at: Date | null;
    result: Json | null;
    error: { code: string; message: string } | null;
}

interface StepRow
{
    idx: number;
    node: WorkflowStep["node"];
    outcome: WorkflowStep["outcome"];
    at: Date;
}

const WORKFLOW_COLUMNS = "id, tenant_id, project_id, name, version, enabled, created_at, updated_at";
const VERSION_COLUMNS = "workflow_id, tenant_id, version, source, triggers, apps, deployed_by, created_at";
const RUN_COLUMNS = "id, tenant_id, workflow_id, version, started_by, input, trigger_key, status, started_at, ended_at, result, error";

const toWorkflow = (row: WorkflowRow): Workflow => ({
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    name: row.name,
    version: row.version,
    enabled: row.enabled,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

const toVersion = (row: VersionRow): WorkflowVersion => ({
    workflowId: row.workflow_id,
    tenantId: row.tenant_id,
    version: row.version,
    source: row.source,
    triggers: row.triggers,
    apps: row.apps,
    ...(row.deployed_by === null ? {} : { deployedBy: row.deployed_by }),
    createdAt: iso(row.created_at),
});

const toRun = (row: RunRow): WorkflowRun => ({
    id: row.id,
    tenantId: row.tenant_id,
    workflowId: row.workflow_id,
    version: row.version,
    startedBy: row.started_by,
    input: row.input,
    ...(row.trigger_key === null ? {} : { triggerKey: row.trigger_key }),
    status: row.status,
    startedAt: iso(row.started_at),
    ...(row.ended_at === null ? {} : { endedAt: iso(row.ended_at) }),
    // ⚠ 끝난 값이 JSON 의 null 이면 칸은 SQL 의 null 이 아니라 jsonb 'null' 이다. 완료면 늘 싣는다
    ...(row.status === "done" ? { result: row.result } : {}),
    ...(row.error === null ? {} : { error: row.error }),
});

const toStep = (row: StepRow): WorkflowStep => ({ index: row.idx, node: row.node, outcome: row.outcome, at: iso(row.at) });

export { RUN_COLUMNS, toRun, type RunRow };

export const postgresWorkflows = ({ rows, transaction }: Database): WorkflowStore => ({
    listWorkflows: async (tenantId, projectId) =>
        (await rows<WorkflowRow & { last_id: string | null; last_status: WorkflowRunStatus | null; last_started_at: Date | null }>(
            `select w.id, w.tenant_id, w.project_id, w.name, w.version, w.enabled, w.created_at, w.updated_at,
                    l.id as last_id, l.status as last_status, l.started_at as last_started_at
             from os.workflow w
             left join lateral (
                 select r.id, r.status, r.started_at from os.workflow_run r
                 where r.tenant_id = w.tenant_id and r.workflow_id = w.id
                 order by r.started_at desc, r.id desc limit 1
             ) l on true
             where w.tenant_id = $1 and w.project_id = $2
             order by w.name collate "C"`,
            [tenantId, projectId],
        )).map((row): WorkflowSummary => (row.last_id === null || row.last_status === null || row.last_started_at === null
            ? toWorkflow(row)
            : { ...toWorkflow(row), lastRun: { id: row.last_id, status: row.last_status, startedAt: iso(row.last_started_at) } })),
    getWorkflow: async (tenantId, id) =>
    {
        const [row] = await rows<WorkflowRow>(`select ${WORKFLOW_COLUMNS} from os.workflow where tenant_id = $1 and id = $2`, [tenantId, id]);

        return row === undefined ? undefined : toWorkflow(row);
    },
    deployWorkflow: async (tenantId, next) =>
        transaction(async (client) =>
        {
            const project = await client.query("select 1 from os.project where tenant_id = $1 and id = $2", [tenantId, next.projectId]);

            if (project.rowCount === 0)
            {
                return undefined;
            }

            // ⚠ 같은 이름이 있으면 그 줄의 버전을 늘린다. 한 문장이라 동시에 올려도 줄은 하나이고 버전은 차례로 는다
            const [workflowRow] = (await client.query<WorkflowRow>(
                `insert into os.workflow as w (id, tenant_id, project_id, name, version, enabled, created_at, updated_at)
                 values ($1, $2, $3, $4, 1, true, $5, $5)
                 on conflict (tenant_id, project_id, name) do update set version = w.version + 1, enabled = true, updated_at = excluded.updated_at
                 returning ${WORKFLOW_COLUMNS}`,
                [next.id, tenantId, next.projectId, next.name, next.now],
            )).rows;

            if (workflowRow === undefined)
            {
                return undefined;
            }

            const [versionRow] = (await client.query<VersionRow>(
                `insert into os.workflow_version (workflow_id, tenant_id, version, source, triggers, apps, deployed_by, created_at)
                 values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8) returning ${VERSION_COLUMNS}`,
                [workflowRow.id, tenantId, workflowRow.version, next.source, JSON.stringify(next.triggers), JSON.stringify(next.apps), next.deployedBy ?? null, next.now],
            )).rows;

            return versionRow === undefined ? undefined : { workflow: toWorkflow(workflowRow), version: toVersion(versionRow) };
        }),
    getWorkflowVersion: async (tenantId, workflowId, version) =>
    {
        const [row] = await rows<VersionRow>(`select ${VERSION_COLUMNS} from os.workflow_version where tenant_id = $1 and workflow_id = $2 and version = $3`, [tenantId, workflowId, version]);

        return row === undefined ? undefined : toVersion(row);
    },
    setWorkflowEnabled: async (tenantId, id, enabled, now) =>
    {
        const [row] = await rows<WorkflowRow>(`update os.workflow set enabled = $3, updated_at = $4 where tenant_id = $1 and id = $2 returning ${WORKFLOW_COLUMNS}`, [tenantId, id, enabled, now]);

        return row === undefined ? undefined : toWorkflow(row);
    },
    startWorkflowRun: async (tenantId, run) =>
    {
        const [row] = await rows<RunRow>(
            `insert into os.workflow_run (id, tenant_id, workflow_id, version, started_by, input, status, started_at)
             select $3, w.tenant_id, w.id, w.version, $4, $5::jsonb, 'running', $6 from os.workflow w where w.tenant_id = $1 and w.id = $2 and w.enabled
             on conflict (id) do nothing
             returning ${RUN_COLUMNS}`,
            [tenantId, run.workflowId, run.id, run.startedBy, JSON.stringify(run.input), run.now],
        );

        return row === undefined ? undefined : toRun(row);
    },
    getWorkflowRun: async (tenantId, id) =>
    {
        const [row] = await rows<RunRow>(`select ${RUN_COLUMNS} from os.workflow_run where tenant_id = $1 and id = $2`, [tenantId, id]);

        return row === undefined ? undefined : toRun(row);
    },
    listWorkflowRuns: async (tenantId, workflowId, limit) =>
        (await rows<RunRow>(`select ${RUN_COLUMNS} from os.workflow_run where tenant_id = $1 and workflow_id = $2 order by started_at desc, id desc limit $3`, [tenantId, workflowId, limit])).map(toRun),
    appendWorkflowStep: async (tenantId, runId, step) =>
        (await rows(
            `insert into os.workflow_step (run_id, tenant_id, idx, node, outcome, at)
             select r.id, r.tenant_id, $3, $4::jsonb, $5::jsonb, $6 from os.workflow_run r where r.tenant_id = $1 and r.id = $2 and r.status = 'running'
             on conflict do nothing
             returning idx`,
            [tenantId, runId, step.index, JSON.stringify(step.node), JSON.stringify(step.outcome), step.at],
        )).length > 0,
    listWorkflowSteps: async (tenantId, runId) =>
        (await rows<StepRow>("select idx, node, outcome, at from os.workflow_step where tenant_id = $1 and run_id = $2 order by idx", [tenantId, runId])).map(toStep),
    finishWorkflowRun: async (tenantId, id, end, now) =>
    {
        const [row] = await rows<RunRow>(
            `update os.workflow_run set status = $3, ended_at = $4, result = $5::jsonb, error = $6::jsonb
             where tenant_id = $1 and id = $2 and status = 'running' returning ${RUN_COLUMNS}`,
            [tenantId, id, end.status, now, end.status === "done" ? JSON.stringify(end.result) : null, end.status === "failed" ? JSON.stringify(end.error) : null],
        );

        return row === undefined ? undefined : toRun(row);
    },
});
