import type { WidgetCommentThread } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import type { WidgetCommentStore } from "./store-widget-comments";

/**
 * 메모리 DB 의 화면 댓글. 스레드마다 조직 번호와 댓글을 함께 든다.
 *
 * ⚠ 그 조직의 세션이 아니면 열지 않는다. Postgres 의 외래 키 `(session_id) → os.session` 과 조직 검사와 같다.
 * ⚠ 세션을 삭제하면 그 세션의 스레드도 삭제한다(`memory-store.ts` 의 `deleteSession`). Postgres 는 cascade 로 삭제한다.
 */
export interface StoredWidgetThread
{
    readonly tenantId: string;
    readonly thread: WidgetCommentThread;
}

const copy = (thread: WidgetCommentThread): WidgetCommentThread => ({ ...thread, comments: thread.comments.map((comment) => ({ ...comment })) });

export const memoryWidgetComments = (state: LedgerState, save: () => void): WidgetCommentStore =>
{
    const mine = (tenantId: string, threadId: string): WidgetCommentThread | undefined =>
    {
        const stored = state.widgetThreads[threadId];

        return stored?.tenantId === tenantId ? stored.thread : undefined;
    };

    const put = (tenantId: string, thread: WidgetCommentThread): WidgetCommentThread =>
    {
        state.widgetThreads[thread.id] = { tenantId, thread };
        save();

        return copy(thread);
    };

    return {
        openWidgetThread: async (tenantId, input) =>
        {
            if (state.sessions[input.sessionId]?.tenantId !== tenantId || state.widgetThreads[input.id] !== undefined)
            {
                return undefined;
            }

            return put(tenantId, {
                id: input.id,
                sessionId: input.sessionId,
                toolUseId: input.toolUseId,
                appId: input.appId,
                anchor: input.anchor,
                createdBy: input.createdBy,
                createdAt: input.now,
                comments: [{ id: input.commentId, threadId: input.id, authorKind: "person", authorId: input.createdBy, body: input.body, createdAt: input.now }],
            });
        },
        getWidgetThread: async (tenantId, threadId) =>
        {
            const found = mine(tenantId, threadId);

            return found === undefined ? undefined : copy(found);
        },
        listWidgetThreads: async (tenantId, query) =>
            Object.values(state.widgetThreads)
                .filter(({ tenantId: owner, thread }) =>
                    owner === tenantId
                    && thread.sessionId === query.sessionId
                    && (query.toolUseId === undefined || thread.toolUseId === query.toolUseId)
                    && (query.resolved === undefined || (thread.resolvedAt !== undefined) === query.resolved))
                .map(({ thread }) => copy(thread))
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
        addWidgetComment: async (tenantId, input) =>
        {
            const found = mine(tenantId, input.threadId);

            if (found === undefined)
            {
                return undefined;
            }

            const comment = {
                id: input.id,
                threadId: input.threadId,
                authorKind: input.authorKind,
                authorId: input.authorId,
                ...(input.viaPerson === undefined ? {} : { viaPerson: input.viaPerson }),
                body: input.body,
                createdAt: input.now,
            };

            put(tenantId, { ...found, comments: [...found.comments, comment] });

            return { ...comment };
        },
        editWidgetComment: async (tenantId, edit) =>
        {
            const found = mine(tenantId, edit.threadId);
            const target = found?.comments.find((comment) => comment.id === edit.commentId);

            if (found === undefined || target === undefined)
            {
                return undefined;
            }

            const next = { ...target, body: edit.body, editedAt: edit.now };

            put(tenantId, { ...found, comments: found.comments.map((comment) => (comment.id === edit.commentId ? next : comment)) });

            return { ...next };
        },
        setWidgetThreadResolved: async (tenantId, threadId, resolved) =>
        {
            const found = mine(tenantId, threadId);

            if (found === undefined)
            {
                return undefined;
            }

            const { resolvedAt: _at, resolvedBy: _by, ...open } = found;

            return put(tenantId, resolved === undefined ? open : { ...open, resolvedAt: resolved.at, resolvedBy: resolved.by });
        },
        deleteWidgetThread: async (tenantId, threadId) =>
        {
            if (mine(tenantId, threadId) === undefined)
            {
                return false;
            }

            delete state.widgetThreads[threadId];
            save();

            return true;
        },
    };
};
