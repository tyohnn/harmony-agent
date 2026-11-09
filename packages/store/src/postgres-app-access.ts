import type { AppCall, AppGrant, AppPermission, AppWake, AppWakeStatus, AuditedApi } from "@os-playground/apps";
import type { NoticeSource, Notification, Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 앱 접근(9단계): 동의(`app_grant`) · 앱이 한 일(`app_call`) · 다시 깨우기(`app_wake`) · 받은편지함(`notification` ·
 * 사람마다의 읽음 `notification_read`).
 * `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 다시 깨우기를 끝내는 질의는 `status = 'pending'` 인 행만 고친다. 깨우는 쪽이 둘이어도 먼저 고친 쪽만 행을 받는다.
 * ⚠ 받은편지함을 읽는 사람을 주면 다른 사람이 받는 알림을 빼고, 읽음은 그 사람의 줄(없으면 옛 `read_at`)이다. 읽는 사람이 없으면 옛 `read_at` 만 본다.
 * ⚠ 앱이 한 일은 덧붙이기만 한다(`os.append_only`). 최근 것이 앞이라 `seq desc` 로 읽는다.
 */
interface GrantRow
{
    tenant_id: string;
    app_id: string;
    permissions: Array<AppPermission>;
    share_conversations: boolean;
    granted_at: Date;
    updated_at: Date;
}

interface CallRow
{
    id: string;
    tenant_id: string;
    app_id: string;
    api: AuditedApi;
    status: number;
    permission: AppPermission | null;
    session_id: string | null;
    deployment_id: string | null;
    detail: Record<string, string> | null;
    at: Date;
}

interface WakeRow
{
    id: string;
    tenant_id: string;
    app_id: string;
    app_name: string;
    deployment_id: string;
    session_id: string | null;
    at: Date;
    note: string | null;
    status: AppWakeStatus;
    run_id: string | null;
    created_at: Date;
    settled_at: Date | null;
}

interface NotificationRow
{
    id: string;
    tenant_id: string;
    title: string;
    body: string | null;
    source: NoticeSource;
    recipient_user_id: string | null;
    created_at: Date;
    /** 읽는 사람이 읽은 때(사람마다의 읽음, 없으면 옛 `read_at`) */
    seen_at: Date | null;
}

const toGrant = (row: GrantRow): AppGrant => ({ tenantId: row.tenant_id, appId: row.app_id, permissions: row.permissions, shareConversations: row.share_conversations, grantedAt: iso(row.granted_at), updatedAt: iso(row.updated_at) });

const toCall = (row: CallRow): AppCall => ({
    id: row.id,
    tenantId: row.tenant_id,
    appId: row.app_id,
    api: row.api,
    status: row.status,
    at: iso(row.at),
    ...(row.permission === null ? {} : { permission: row.permission }),
    ...(row.session_id === null ? {} : { sessionId: row.session_id }),
    ...(row.deployment_id === null ? {} : { deploymentId: row.deployment_id }),
    ...(row.detail === null ? {} : { detail: row.detail }),
});

const toWake = (row: WakeRow): AppWake => ({
    id: row.id,
    tenantId: row.tenant_id,
    appId: row.app_id,
    appName: row.app_name,
    deploymentId: row.deployment_id,
    at: iso(row.at),
    status: row.status,
    createdAt: iso(row.created_at),
    ...(row.session_id === null ? {} : { sessionId: row.session_id }),
    ...(row.note === null ? {} : { note: row.note }),
    ...(row.run_id === null ? {} : { runId: row.run_id }),
    ...(row.settled_at === null ? {} : { settledAt: iso(row.settled_at) }),
});

const toNotification = (row: NotificationRow): Notification => ({
    id: row.id,
    tenantId: row.tenant_id,
    title: row.title,
    source: row.source,
    createdAt: iso(row.created_at),
    ...(row.body === null ? {} : { body: row.body }),
    ...(row.recipient_user_id === null ? {} : { recipient: row.recipient_user_id }),
    ...(row.seen_at === null ? {} : { readAt: iso(row.seen_at) }),
});

/**
 * 읽는 사람(자리 `reader`, 값이 null 이면 아무도 아님)의 받은편지함. 다른 사람이 받는 알림은 빼고, 읽음은 그 사람의 줄이 먼저다. 조직은 `$1` 이다
 */
const notificationsFor = (where: string, reader: string): string =>
    `select n.id, n.tenant_id, n.title, n.body, n.source, n.recipient_user_id, n.created_at, coalesce(r.read_at, n.read_at) as seen_at
     from os.notification n
     left join os.notification_read r on r.tenant_id = n.tenant_id and r.notification_id = n.id and r.user_id = ${reader}::uuid
     where n.tenant_id = $1 and (${reader}::uuid is null or n.recipient_user_id is null or n.recipient_user_id = ${reader}::uuid) and ${where}`;

type AccessMethods =
    | "saveAppGrant" | "getAppGrant" | "listAppGrants" | "deleteAppGrant"
    | "recordAppCall" | "listAppCalls"
    | "scheduleAppWake" | "dueAppWakes" | "settleAppWake" | "listAppWakes"
    | "addNotification" | "listNotifications" | "markNotificationRead";

export const postgresAppAccess = ({ rows }: Database): Pick<Store, AccessMethods> => ({
    saveAppGrant: async (tenantId, grant) =>
    {
        const [row] = await rows<GrantRow>(
            `insert into os.app_grant (tenant_id, app_id, permissions, share_conversations, granted_at, updated_at) values ($1, $2, $3, coalesce($5, false), $4, $4)
             on conflict (tenant_id, app_id) do update set permissions = excluded.permissions, updated_at = excluded.updated_at,
                 share_conversations = coalesce($5, os.app_grant.share_conversations)
             returning *`,
            [tenantId, grant.appId, [...grant.permissions], grant.now, grant.shareConversations ?? null],
        );

        if (row === undefined)
        {
            throw new Error("앱의 동의를 적지 못했어요");
        }

        return toGrant(row);
    },
    getAppGrant: async (tenantId, appId) =>
    {
        const [row] = await rows<GrantRow>("select * from os.app_grant where tenant_id = $1 and app_id = $2", [tenantId, appId]);

        return row === undefined ? undefined : toGrant(row);
    },
    listAppGrants: async (tenantId) => (await rows<GrantRow>("select * from os.app_grant where tenant_id = $1 order by app_id", [tenantId])).map(toGrant),
    deleteAppGrant: async (tenantId, appId) =>
        (await rows<{ app_id: string }>("delete from os.app_grant where tenant_id = $1 and app_id = $2 returning app_id", [tenantId, appId])).length > 0,

    recordAppCall: async (tenantId, call) =>
    {
        const [row] = await rows<CallRow>(
            `insert into os.app_call (id, tenant_id, app_id, api, status, permission, session_id, deployment_id, detail, at)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning *`,
            [call.id, tenantId, call.appId, call.api, call.status, call.permission ?? null, call.sessionId ?? null, call.deploymentId ?? null, call.detail === undefined ? null : JSON.stringify(call.detail), call.at],
        );

        if (row === undefined)
        {
            throw new Error("앱이 한 일을 적지 못했어요");
        }

        return toCall(row);
    },
    listAppCalls: async (tenantId, filter = {}) =>
        (await rows<CallRow>(
            `select * from os.app_call
             where tenant_id = $1 and ($2::text is null or app_id = $2) and ($3::uuid is null or session_id = $3) and ($4::text is null or api = $4)
             order by seq desc limit $5`,
            [tenantId, filter.appId ?? null, filter.sessionId ?? null, filter.api ?? null, filter.limit ?? null],
        )).map(toCall),

    scheduleAppWake: async (tenantId, wake) =>
    {
        const [row] = await rows<WakeRow>(
            `insert into os.app_wake (id, tenant_id, app_id, app_name, deployment_id, session_id, at, note, created_at)
             select $1, $2, $3, $4, $5, $6, $7, $8, $9 where exists (select 1 from os.instance where tenant_id = $2 and id = $5)
             returning *`,
            [wake.id, tenantId, wake.appId, wake.appName, wake.deploymentId, wake.sessionId ?? null, wake.at, wake.note ?? null, wake.createdAt],
        );

        return row === undefined ? undefined : toWake(row);
    },
    dueAppWakes: async (tenantId, now) =>
        (await rows<WakeRow>("select * from os.app_wake where tenant_id = $1 and status = 'pending' and at <= $2 order by at, id", [tenantId, now])).map(toWake),
    settleAppWake: async (tenantId, id, settled) =>
    {
        const [row] = await rows<WakeRow>(
            "update os.app_wake set status = $3, run_id = $4, settled_at = $5 where tenant_id = $1 and id = $2 and status = 'pending' returning *",
            [tenantId, id, settled.status, settled.runId ?? null, settled.now],
        );

        return row === undefined ? undefined : toWake(row);
    },
    listAppWakes: async (tenantId, filter = {}) =>
        (await rows<WakeRow>(
            "select * from os.app_wake where tenant_id = $1 and ($2::uuid is null or deployment_id = $2) and ($3::text is null or app_id = $3) order by at, id",
            [tenantId, filter.deploymentId ?? null, filter.appId ?? null],
        )).map(toWake),

    addNotification: async (tenantId, notification) =>
    {
        await rows(
            "insert into os.notification (id, tenant_id, title, body, source, recipient_user_id, created_at) values ($1, $2, $3, $4, $5, $6, $7)",
            [notification.id, tenantId, notification.title, notification.body ?? null, JSON.stringify(notification.source), notification.recipient ?? null, notification.createdAt],
        );

        const [row] = await rows<NotificationRow>(notificationsFor("n.id = $2", "$3"), [tenantId, notification.id, null]);

        if (row === undefined)
        {
            throw new Error("알림을 적지 못했어요");
        }

        return toNotification(row);
    },
    listNotifications: async (tenantId, filter = {}) =>
        (await rows<NotificationRow>(
            `${notificationsFor("(not $2 or coalesce(r.read_at, n.read_at) is null)", "$4")} order by n.created_at desc, n.seq desc limit $3`,
            [tenantId, filter.unread === true, filter.limit ?? null, filter.reader ?? null],
        )).map(toNotification),
    markNotificationRead: async (tenantId, id, now, reader) =>
    {
        if (reader === undefined)
        {
            await rows("update os.notification set read_at = coalesce(read_at, $3) where tenant_id = $1 and id = $2", [tenantId, id, now]);
        }
        else
        {
            // ⚠ 그 사람이 볼 수 있는 그 조직의 알림일 때만 적는다. 처음 읽은 때를 둔다
            await rows(
                `insert into os.notification_read (tenant_id, notification_id, user_id, read_at)
                 select n.tenant_id, n.id, $3::uuid, $4 from os.notification n
                 where n.tenant_id = $1 and n.id = $2 and (n.recipient_user_id is null or n.recipient_user_id = $3::uuid)
                 on conflict (notification_id, user_id) do nothing`,
                [tenantId, id, reader, now],
            );
        }

        const [row] = await rows<NotificationRow>(notificationsFor("n.id = $2", "$3"), [tenantId, id, reader ?? null]);

        return row === undefined ? undefined : toNotification(row);
    },
});
