import type { NewNotification, Notification } from "./inbox";

/**
 * Store 포트 가운데 받은편지함. `Store` 가 이 포트를 함께 든다.
 */
export interface InboxStore
{
    addNotification(tenantId: string, notification: NewNotification): Promise<Notification>;
    /**
     * 받은편지함. 최근 것이 앞이다. `unread` 면 읽지 않은 것만 준다.
     * `reader` 를 주면 그 사람의 받은편지함이다. 다른 사람이 받는 알림은 빼고, `readAt` 은 그 사람이 읽은 때다. 읽는 사람이 없으면 누구의 읽음도 싣지 않는다.
     */
    listNotifications(tenantId: string, filter?: { readonly unread?: boolean; readonly limit?: number; readonly reader?: string }): Promise<ReadonlyArray<Notification>>;
    /**
     * 읽는 사람의 읽음을 적는다. 이미 읽었으면 처음 읽은 때를 둔다. 없는 알림이나 다른 사람이 받는 알림이면 `undefined` 다
     */
    markNotificationRead(tenantId: string, id: string, now: string, reader: string): Promise<Notification | undefined>;
}
