import type { AppSubscription, SubscriptionStatus } from "@os-playground/apps";
import type { Store } from "@os-playground/ledger";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 앱 이벤트 구독(8b). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 구독은 (tenant_id, app_id, deployment_id) 하나에 하나다. 다시 세우면 유일 제약에 걸려 번호와 만든 때를 두고 칸만 바꾼다.
 */
interface SubscriptionRow
{
    id: string;
    tenant_id: string;
    app_id: string;
    deployment_id: string;
    event_names: Array<string>;
    secret: string;
    status: SubscriptionStatus;
    created_at: Date;
    updated_at: Date;
}

const toSubscription = (row: SubscriptionRow): AppSubscription => ({
    id: row.id,
    tenantId: row.tenant_id,
    appId: row.app_id,
    deploymentId: row.deployment_id,
    eventNames: row.event_names,
    secret: row.secret,
    status: row.status,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

type SubscriptionMethods = "saveAppSubscription" | "getAppSubscription" | "listAppSubscriptions" | "deleteAppSubscription";

export const postgresAppSubscriptions = ({ rows }: Database): Pick<Store, SubscriptionMethods> => ({
    saveAppSubscription: async (tenantId, subscription) =>
    {
        const [row] = await rows<SubscriptionRow>(
            `insert into apps.app_subscription (id, tenant_id, app_id, deployment_id, event_names, secret, status, created_at, updated_at)
             select $1, $2, $3, $4, $5, $6, $7, $8, $8 where exists (select 1 from agents.instance where tenant_id = $2 and id = $4)
             on conflict (tenant_id, app_id, deployment_id) do update set
                 event_names = excluded.event_names, secret = excluded.secret, status = excluded.status, updated_at = excluded.updated_at
             returning *`,
            [subscription.id, tenantId, subscription.appId, subscription.deploymentId, [...subscription.eventNames], subscription.secret, subscription.status, subscription.now],
        );

        return row === undefined ? undefined : toSubscription(row);
    },
    getAppSubscription: async (tenantId, id) =>
    {
        const [row] = await rows<SubscriptionRow>("select * from apps.app_subscription where tenant_id = $1 and id = $2", [tenantId, id]);

        return row === undefined ? undefined : toSubscription(row);
    },
    listAppSubscriptions: async (tenantId, filter = {}) =>
        (await rows<SubscriptionRow>(
            `select * from apps.app_subscription
             where tenant_id = $1 and ($2::text is null or app_id = $2) and ($3::uuid is null or deployment_id = $3)
             order by created_at, seq`,
            [tenantId, filter.appId ?? null, filter.deploymentId ?? null],
        )).map(toSubscription),
    deleteAppSubscription: async (tenantId, id) =>
        (await rows<{ id: string }>("delete from apps.app_subscription where tenant_id = $1 and id = $2 returning id", [tenantId, id])).length > 0,
});
