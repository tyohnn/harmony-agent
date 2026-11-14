import type { WidgetAnchor, WidgetComment, WidgetCommentThread } from "@os-playground/apps";

/**
 * Store 포트 가운데 앱 화면에 단 댓글(2026-11-09, 2a). 스레드는 세션 안의 화면(도구 호출 번호) 하나에 붙고 댓글을 차례대로 든다. `Store` 가
 * 이 포트를 함께 든다.
 *
 * ⚠ DB 는 그 조직의 세션인지만 지킨다. 누가 그 세션을 볼 수 있는지, 누가 고치고 삭제할 수 있는지는 커널(`widget-comments.ts`)이 판정한다.
 * ⚠ 세션을 삭제하면 그 세션의 스레드가, 스레드를 삭제하면 그 댓글이 함께 삭제된다(Postgres 는 외래 키의 cascade).
 */
export interface NewWidgetThread
{
    readonly id: string;
    readonly sessionId: string;
    readonly toolUseId: string;
    readonly appId: string;
    readonly anchor: WidgetAnchor;
    readonly createdBy: string;
    /** 첫 댓글 */
    readonly commentId: string;
    readonly body: string;
    readonly now: string;
}

export interface NewWidgetComment
{
    readonly id: string;
    readonly threadId: string;
    readonly authorKind: WidgetComment["authorKind"];
    readonly authorId: string;
    readonly viaPerson?: string;
    readonly body: string;
    readonly now: string;
}

export interface WidgetThreadQuery
{
    readonly sessionId: string;
    /** 주면 그 화면의 스레드만 */
    readonly toolUseId?: string;
    /** `false` 면 해결하지 않은 것만, `true` 면 해결한 것만, 주지 않으면 모두 */
    readonly resolved?: boolean;
}

export interface WidgetCommentStore
{
    /** 스레드를 첫 댓글과 함께 연다. 그 조직의 세션이 아니면 열지 않고 `undefined` 다 */
    openWidgetThread(tenantId: string, thread: NewWidgetThread): Promise<WidgetCommentThread | undefined>;
    getWidgetThread(tenantId: string, threadId: string): Promise<WidgetCommentThread | undefined>;
    /** 새 스레드부터 돌려준다 */
    listWidgetThreads(tenantId: string, query: WidgetThreadQuery): Promise<ReadonlyArray<WidgetCommentThread>>;
    /** 스레드가 그 조직의 것이 아니면 달지 않고 `undefined` 다 */
    addWidgetComment(tenantId: string, comment: NewWidgetComment): Promise<WidgetComment | undefined>;
    /** 그 스레드의 댓글이 아니면 고치지 않고 `undefined` 다 */
    editWidgetComment(tenantId: string, edit: { readonly threadId: string; readonly commentId: string; readonly body: string; readonly now: string }): Promise<WidgetComment | undefined>;
    /** 해결한 사람과 때를 주면 해결, `undefined` 면 다시 연다 */
    setWidgetThreadResolved(tenantId: string, threadId: string, resolved: { readonly by: string; readonly at: string } | undefined): Promise<WidgetCommentThread | undefined>;
    /** 삭제한 스레드가 있었으면 `true` 다 */
    deleteWidgetThread(tenantId: string, threadId: string): Promise<boolean>;
}
