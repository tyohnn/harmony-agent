import type { Notification } from "@os-playground/collab";
import { ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";

export type InboxLedger = Pick<Store, "addNotification" | "listNotifications" | "markNotificationRead">;

/**
 * 메모리 장부의 받은편지함(9단계). Postgres 의 `notification` 과 같은 규칙이다.
 *
 * ⚠ 최근 것이 앞이다. 같은 때에 온 알림은 나중에 온 것이 앞이다.
 * ⚠ 읽음은 한 번만 적는다. 다시 읽어도 처음 읽은 때가 남는다.
 */
export const memoryInbox = (state: LedgerState, save: () => void): InboxLedger => ({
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
            .filter((row) => row.tenantId === tenantId && (filter.unread !== true || row.readAt === undefined))
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt));

        return (filter.limit === undefined ? rows : rows.slice(0, filter.limit)).map((row) => structuredClone(row));
    },
    markNotificationRead: async (tenantId, id, now) =>
    {
        const found = ofTenant(state.notifications, tenantId, id);

        if (found === undefined)
        {
            return undefined;
        }

        const record: Notification = found.readAt === undefined ? { ...found, readAt: now } : found;

        state.notifications[id] = record;
        save();

        return structuredClone(record);
    },
});
