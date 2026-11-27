import type { WorkflowAppEventStore, WorkflowAppSubscription } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 워크플로 앱 이벤트 구독(`os.workflow_app_event`, `20261127002000`).
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 외래 키가 (workflow_id, tenant_id) 쌍을 가리켜 다른 조직의 워크플로에 구독을 두지 못한다.
 * ⚠ 새 구독은 `on conflict do nothing` 으로 넣고 다시 읽는다. 같은 (워크플로, 앱, 이벤트)를 동시에 넣어도 먼저 들어간 줄과 비밀이 이긴다.
 */
interface SubscriptionRow
{
    id: string;
    tenant_id: string;
    workflow_id: string;
    app_id: string;
    event: string;
    secret: string;
    status: WorkflowAppSubscription["status"];
    created_at: Date;
    updated_at: Date;
}

const COLUMNS = "id, tenant_id, workflow_id, app_id, event, secret, status, created_at, updated_at";

const toSubscription = (row: SubscriptionRow): WorkflowAppSubscription => ({
    id: row.id,
    tenantId: row.tenant_id,
    workflowId: row.workflow_id,
    appId: row.app_id,
    event: row.event,
    status: row.status,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

const withSecret = (row: SubscriptionRow | undefined) => (row === undefined ? undefined : { subscription: toSubscription(row), secret: row.secret });

export const postgresWorkflowAppEvents = ({ rows }: Database): WorkflowAppEventStore => ({
    listWorkflowAppSubscriptions: async (tenantId, workflowId) =>
        (await rows<SubscriptionRow>(`select ${COLUMNS} from os.workflow_app_event where tenant_id = $1 and workflow_id = $2 order by app_id collate "C", event collate "C"`, [tenantId, workflowId]))
            .map(toSubscription),
    getWorkflowAppSubscription: async (tenantId, id) =>
        withSecret((await rows<SubscriptionRow>(`select ${COLUMNS} from os.workflow_app_event where tenant_id = $1 and id = $2`, [tenantId, id]))[0]),
    openWorkflowAppSubscription: async (tenantId, wanted) =>
    {
        await rows(
            `insert into os.workflow_app_event (id, tenant_id, workflow_id, app_id, event, secret, status, created_at, updated_at)
             select $3, w.tenant_id, w.id, $4, $5, $6, 'pending', $7, $7 from os.workflow w where w.tenant_id = $1 and w.id = $2
             on conflict do nothing`,
            [tenantId, wanted.workflowId, wanted.id, wanted.appId, wanted.event, wanted.secret, wanted.now],
        );

        return withSecret((await rows<SubscriptionRow>(
            `select ${COLUMNS} from os.workflow_app_event where tenant_id = $1 and workflow_id = $2 and app_id = $3 and event = $4`,
            [tenantId, wanted.workflowId, wanted.appId, wanted.event],
        ))[0]);
    },
    activateWorkflowAppSubscription: async (tenantId, id, now) =>
    {
        const [row] = await rows<SubscriptionRow>(`update os.workflow_app_event set status = 'active', updated_at = $3 where tenant_id = $1 and id = $2 returning ${COLUMNS}`, [tenantId, id, now]);

        return row === undefined ? undefined : toSubscription(row);
    },
    dropWorkflowAppSubscription: async (tenantId, id) =>
        (await rows("delete from os.workflow_app_event where tenant_id = $1 and id = $2 returning id", [tenantId, id])).length > 0,
});
