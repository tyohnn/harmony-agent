import type { ChannelScope } from "./channel";
import type { SpaceScope } from "./drive";

/**
 * 조직의 받은편지함(9단계). 사람이 호출하지 않은 일이 사람에게 알릴 것을 한곳에 모은다.
 *
 * | 보낸 이 | 언제 |
 * |---|---|
 * | 앱(`app_actor`) | 9단계의 `notify` 권한으로 앱이 알림을 보낼 때. 앱을 호출한 세션과 그 고용한 에이전트가 함께 남는다 |
 * | 고용한 에이전트의 세션(`session_actor`) | 10c 의 시스템 도구 `inbox.report` 가 쓰던 자리다. 그 도구는 2026-11-06 에 걷었고, 남은 행을 읽을 수 있게 모양은 둔다 |
 * | 메모리 정리기(`memory_compiler`) | 정리하다 메모리 파일의 충돌을 찾았을 때(2026-11-06). 그 공간과 파일이 함께 남는다 |
 * | 채널의 사람(`channel_mention`) | 사람이 채널 본문 · 스레드 답글에서 다른 사람을 `@` 로 멘션했을 때(2026-11-09, `mention-notice.ts`). 호출한 사람 하나에게만 간다 |
 * | 워크플로의 승인(`workflow_approval`) | 워크플로의 실행이 `ctx.approve()` 에서 기다릴 때(2026-11-26). 프로젝트를 만든 사람 하나에게만 간다 |
 *
 * ⚠ **받는 이는 받는 사람 칸(`recipient`)이 정한다.** 칸이 없으면 그 알림이 나온 대화를 볼 수 있는 사람 모두이고, 있으면 그 사람 하나다.
 * ⚠ **읽음은 사람마다다**(2026-11-09). DB 는 읽은 사람마다 한 줄을 두고, 목록은 읽는 사람(`reader`)의 읽음을 `readAt` 에 싣는다. 사람마다의
 *    읽음 전에 조직에 하나로 적힌 읽음은 그때의 구성원 모두의 읽음으로 옮겼다(`20261109006000_notification_read_backfill.sql`).
 * ⚠ 알림의 글은 보낸 이가 정한 것이다. 화면은 글로만 그리고 링크나 HTML 로 읽지 않는다.
 * ⚠ **보고의 채널 · 스레드는 모델이 적은 것이 아니라 커널이 그 세션에서 찾은 것이다.** 스레드 세션이면 그 스레드, 채널의 이벤트가 실행한
 *    세션이면 그 채널(과 스레드)이고, 어디에도 서지 않은 세션이면 없다. 화면은 이 칸으로만 채널과 스레드의 링크를 짓는다.
 */
export type NoticeSource =
    | { readonly type: "app_actor"; readonly appId: string; readonly appName: string; readonly sessionId?: string; readonly deploymentId?: string }
    | {
        readonly type: "session_actor";
        readonly sessionId: string;
        readonly instanceId: string;
        /** 보고한 세션이 선 채널 */
        readonly channel?: ChannelScope;
        /** 보고한 세션이 선 스레드(뿌리 메시지의 번호). 채널이 있을 때만 있다 */
        readonly threadId?: string;
    }
    /**
     * 백그라운드 정리기(2026-11-06). 메모리 파일에 새로 배운 것과 적힌 것이 맞지 않을 때 알린다. 그 공간을 읽을 수 있는 사람에게만 서고, 알림의 글에는
     * 두 주장을 싣지 않는다(메모리 탭에서 본다)
     */
    | { readonly type: "memory_compiler"; readonly space: SpaceScope; readonly path: string; readonly sessionId?: undefined }
    /**
     * 채널에서 사람이 다른 사람을 멘션한 말(2026-11-09). 그 채널과 링크를 지을 메시지(본문이면 그 메시지, 스레드 답글이면 뿌리 메시지)와 호출한 사람을 적는다.
     * 받는 사람이 그 채널을 볼 수 없게 되면 서지 않는다
     */
    | { readonly type: "channel_mention"; readonly channel: ChannelScope; readonly messageId: string; readonly by: { readonly userId: string; readonly name: string }; readonly sessionId?: undefined }
    /**
     * 워크플로의 실행이 승인을 기다린다(2026-11-26). 그 프로젝트의 채널과 실행 · 노드의 자리를 적는다. 받는 사람은 프로젝트를 만든 사람이고,
     * 그 사람이 프로젝트를 볼 수 없게 되면 서지 않는다
     */
    | {
        readonly type: "workflow_approval";
        readonly channel: ChannelScope;
        readonly runId: string;
        readonly index: number;
        readonly workflowName: string;
        readonly sessionId?: undefined;
    };

export interface Notification
{
    readonly id: string;
    readonly tenantId: string;
    readonly title: string;
    readonly body?: string;
    readonly source: NoticeSource;
    /** 받는 사람(사람 번호). 없으면 그 알림이 나온 대화를 볼 수 있는 사람 모두다 */
    readonly recipient?: string;
    readonly createdAt: string;
    /** 읽는 사람이 읽은 때. 아직 읽지 않았으면 없다 */
    readonly readAt?: string;
}

export type NewNotification = Omit<Notification, "tenantId" | "readAt">;

/** 읽지 않은 알림의 수 */
export const unreadCount = (notifications: ReadonlyArray<Pick<Notification, "readAt">>): number => notifications.filter((notification) => notification.readAt === undefined).length;
