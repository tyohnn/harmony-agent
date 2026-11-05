/**
 * 조직의 받은편지함(9단계). 사람이 부르지 않은 일이 사람에게 알릴 것을 한곳에 모은다.
 *
 * | 보낸 이 | 언제 |
 * |---|---|
 * | 앱(`app_actor`) | 9단계의 `notify` 권한으로 앱이 알림을 보낼 때. 앱을 부른 세션과 그 배포가 함께 남는다 |
 * | 배포의 세션(`session_actor`) | 채널 도구(10c)의 `inbox.report` 처럼 에이전트가 사람에게 보고할 때 |
 *
 * ⚠ **받는 이는 조직의 사람 모두다.** 로그인 전의 창은 사람이 하나라서 읽음 표시도 조직에 하나다. 사람이 여럿이 되면 사람마다의
 *    읽음을 따로 둔다.
 * ⚠ 알림의 글은 보낸 이가 정한 것이다. 화면은 글로만 그리고 링크나 HTML 로 읽지 않는다.
 */
export type NoticeSource =
    | { readonly type: "app_actor"; readonly appId: string; readonly appName: string; readonly sessionId?: string; readonly deploymentId?: string }
    | { readonly type: "session_actor"; readonly sessionId: string; readonly instanceId: string };

export interface Notification
{
    readonly id: string;
    readonly tenantId: string;
    readonly title: string;
    readonly body?: string;
    readonly source: NoticeSource;
    readonly createdAt: string;
    /** 읽은 때. 아직 읽지 않았으면 없다 */
    readonly readAt?: string;
}

export type NewNotification = Omit<Notification, "tenantId" | "readAt">;

/** 읽지 않은 알림의 수 */
export const unreadCount = (notifications: ReadonlyArray<Pick<Notification, "readAt">>): number => notifications.filter((notification) => notification.readAt === undefined).length;
