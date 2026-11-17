import type { Notification } from "./inbox";
import { ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";

export type InboxLedger = Pick<Store, "addNotification" | "listNotifications" | "markNotificationRead">;

/**
 * 메모리 DB 의 받은편지함(9단계). Postgres 의 `notification` · `notification_read` 와 같은 규칙이다.
 *
 * ⚠ 최근 것이 앞이다. 같은 때에 온 알림은 나중에 온 것이 앞이다.
 * ⚠ 읽음은 한 번만 적는다. 다시 읽어도 처음 읽은 때가 남는다.
 * ⚠ 읽는 사람(`reader`)을 주면 다른 사람이 받는 알림은 없는 것이고, 읽음은 그 사람의 줄이다. 읽는 사람이 없으면 읽음을 담지 않는다.
 * ⚠ 파일 DB 의 옛 줄에 남은 조직의 읽음(`readAt`)은 읽지 않는다. 개발용 DB 라 옮기지 않고, 그 알림은 모두에게 다시 읽지 않은 것이 된다.
 */
export const memoryInbox = (state: LedgerState, save: () => void): InboxLedger =>
{
    const forReader = (row: Notification, reader: string | undefined): Notification | undefined =>
    {
        const { readAt: _legacy, ...rest } = row;

        if (reader === undefined)
        {
            return rest;
        }

        if (row.recipient !== undefined && row.recipient !== reader)
        {
            return undefined;
        }

        const readAt = state.notificationReads[row.id]?.[reader];

        return readAt === undefined ? rest : { ...rest, readAt };
    };

    return {
        addNotification: async (tenantId, notification) =>
        {
            const record: Notification = { ...structuredClone(notification), tenantId };

            state.notifications[record.id] = record;
            save();

            return structuredClone(record);
        },
        listNotifications: async (tenantId, filter = {}) =>
        {
            const rows = Object.values(state.notifications)
                .reverse()
                .filter((row) => row.tenantId === tenantId)
                .flatMap((row) =>
                {
                    const seen = forReader(row, filter.reader);

                    return seen === undefined || (filter.unread === true && seen.readAt !== undefined) ? [] : [seen];
                })
                .sort((left, right) => right.createdAt.localeCompare(left.createdAt));

            return (filter.limit === undefined ? rows : rows.slice(0, filter.limit)).map((row) => structuredClone(row));
        },
        markNotificationRead: async (tenantId, id, now, reader) =>
        {
            const found = ofTenant(state.notifications, tenantId, id);

            if (found === undefined || forReader(found, reader) === undefined)
            {
                return undefined;
            }

            const reads = state.notificationReads[id] ?? {};

            state.notificationReads[id] = { ...reads, [reader]: reads[reader] ?? now };
            save();

            return structuredClone(forReader(found, reader));
        },
    };
};
