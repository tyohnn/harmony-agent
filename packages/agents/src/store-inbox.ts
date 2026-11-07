import type { NewNotification, Notification } from "./inbox";

/**
 * 장부의 포트 가운데 받은편지함. `Store` 가 이 포트를 함께 든다.
 */
export interface InboxStore
{
    addNotification(tenantId: string, notification: NewNotification): Promise<Notification>;
    /** 받은편지함. 최근 것이 앞이다. `unread` 면 읽지 않은 것만 준다 */
    listNotifications(tenantId: string, filter?: { readonly unread?: boolean; readonly limit?: number }): Promise<ReadonlyArray<Notification>>;
    /** 읽음으로 적는다. 이미 읽었으면 처음 읽은 때를 둔다. 없는 알림은 `undefined` 다 */
    markNotificationRead(tenantId: string, id: string, now: string): Promise<Notification | undefined>;
}
