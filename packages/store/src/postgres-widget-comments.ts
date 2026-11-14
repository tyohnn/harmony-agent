import { readAnchor, type WidgetComment, type WidgetCommentThread } from "@os-playground/apps";
import type { WidgetCommentStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 화면 댓글(`os.widget_comment_thread` · `os.widget_comment`, `20261109004000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을
 * DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 댓글 표에는 tenant_id 가 없어서 스레드를 거쳐 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기와 커널이 정한다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 * ⚠ DB 에 둔 고정점이 지금의 규칙(`readAnchor`)에 맞지 않으면 그 스레드는 돌려주지 않는다. 손으로 고친 행이 화면을 깨지 않게 한다.
 */
interface ThreadRow
{
    id: string;
    session_id: string;
    tool_use_id: string;
    app_id: string;
    anchor: unknown;
    created_by: string;
    created_at: Date;
    resolved_at: Date | null;
    resolved_by: string | null;
}

interface CommentRow
{
    id: string;
    thread_id: string;
    author_kind: "person" | "agent";
    author_id: string;
    via_person: string | null;
    body: string;
    created_at: Date;
    edited_at: Date | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const uuids = (...values: ReadonlyArray<string | undefined>): boolean => values.every((value) => value === undefined || UUID.test(value));

const toComment = (row: CommentRow): WidgetComment => ({
    id: row.id,
    threadId: row.thread_id,
    authorKind: row.author_kind,
    authorId: row.author_id,
    ...(row.via_person === null ? {} : { viaPerson: row.via_person }),
    body: row.body,
    createdAt: iso(row.created_at),
    ...(row.edited_at === null ? {} : { editedAt: iso(row.edited_at) }),
});

const toThread = (row: ThreadRow, comments: ReadonlyArray<CommentRow>): WidgetCommentThread | undefined =>
{
    const anchor = readAnchor(row.anchor);

    return anchor === undefined
        ? undefined
        : {
            id: row.id,
            sessionId: row.session_id,
            toolUseId: row.tool_use_id,
            appId: row.app_id,
            anchor,
            createdBy: row.created_by,
            createdAt: iso(row.created_at),
            ...(row.resolved_at === null || row.resolved_by === null ? {} : { resolvedAt: iso(row.resolved_at), resolvedBy: row.resolved_by }),
            comments: comments.filter((comment) => comment.thread_id === row.id).map(toComment),
        };
};

export const postgresWidgetComments = ({ rows, transaction }: Database): WidgetCommentStore =>
{
    const withComments = async (threads: ReadonlyArray<ThreadRow>): Promise<ReadonlyArray<WidgetCommentThread>> =>
    {
        if (threads.length === 0)
        {
            return [];
        }

        const comments = await rows<CommentRow>("select * from os.widget_comment where thread_id = any($1::uuid[]) order by created_at, id", [threads.map((thread) => thread.id)]);

        return threads.flatMap((thread) => toThread(thread, comments) ?? []);
    };

    const getThread = async (tenantId: string, threadId: string): Promise<WidgetCommentThread | undefined> =>
    {
        if (!uuids(threadId))
        {
            return undefined;
        }

        const found = await rows<ThreadRow>("select * from os.widget_comment_thread where tenant_id = $1 and id = $2", [tenantId, threadId]);

        return (await withComments(found))[0];
    };

    return {
        openWidgetThread: async (tenantId, input) =>
        {
            if (!uuids(input.id, input.sessionId, input.createdBy, input.commentId))
            {
                return undefined;
            }

            const opened = await transaction(async (client) =>
            {
                const thread = await client.query(
                    `insert into os.widget_comment_thread (id, tenant_id, session_id, tool_use_id, app_id, anchor, created_by, created_at)
                     select $1, $2, $3, $4, $5, $6, $7, $8
                     where exists (select 1 from os.session where id = $3 and tenant_id = $2)
                     on conflict (id) do nothing
                     returning id`,
                    [input.id, tenantId, input.sessionId, input.toolUseId, input.appId, JSON.stringify(input.anchor), input.createdBy, input.now],
                );

                if (thread.rowCount === 0)
                {
                    return false;
                }

                await client.query(
                    "insert into os.widget_comment (id, thread_id, author_kind, author_id, body, created_at) values ($1, $2, 'person', $3, $4, $5)",
                    [input.commentId, input.id, input.createdBy, input.body, input.now],
                );

                return true;
            });

            return opened ? getThread(tenantId, input.id) : undefined;
        },
        getWidgetThread: getThread,
        listWidgetThreads: async (tenantId, query) =>
        {
            if (!uuids(query.sessionId))
            {
                return [];
            }

            const found = await rows<ThreadRow>(
                `select * from os.widget_comment_thread
                 where tenant_id = $1 and session_id = $2
                   and ($3::text is null or tool_use_id = $3)
                   and ($4::boolean is null or (resolved_at is not null) = $4)
                 order by created_at desc, id desc`,
                [tenantId, query.sessionId, query.toolUseId ?? null, query.resolved ?? null],
            );

            return withComments(found);
        },
        addWidgetComment: async (tenantId, input) =>
        {
            if (!uuids(input.id, input.threadId, input.authorId, input.viaPerson))
            {
                return undefined;
            }

            const [row] = await rows<CommentRow>(
                `insert into os.widget_comment (id, thread_id, author_kind, author_id, via_person, body, created_at)
                 select $1, $2, $3, $4, $5, $6, $7
                 where exists (select 1 from os.widget_comment_thread where id = $2 and tenant_id = $8)
                 returning *`,
                [input.id, input.threadId, input.authorKind, input.authorId, input.viaPerson ?? null, input.body, input.now, tenantId],
            );

            return row === undefined ? undefined : toComment(row);
        },
        editWidgetComment: async (tenantId, edit) =>
        {
            if (!uuids(edit.threadId, edit.commentId))
            {
                return undefined;
            }

            const [row] = await rows<CommentRow>(
                `update os.widget_comment set body = $3, edited_at = $4
                 where id = $2 and thread_id = $1
                   and exists (select 1 from os.widget_comment_thread where id = $1 and tenant_id = $5)
                 returning *`,
                [edit.threadId, edit.commentId, edit.body, edit.now, tenantId],
            );

            return row === undefined ? undefined : toComment(row);
        },
        setWidgetThreadResolved: async (tenantId, threadId, resolved) =>
        {
            if (!uuids(threadId, resolved?.by))
            {
                return undefined;
            }

            const updated = await rows<{ id: string }>(
                "update os.widget_comment_thread set resolved_at = $3, resolved_by = $4 where tenant_id = $1 and id = $2 returning id",
                [tenantId, threadId, resolved?.at ?? null, resolved?.by ?? null],
            );

            return updated.length === 0 ? undefined : getThread(tenantId, threadId);
        },
        deleteWidgetThread: async (tenantId, threadId) =>
            uuids(threadId) && (await rows<{ id: string }>("delete from os.widget_comment_thread where tenant_id = $1 and id = $2 returning id", [tenantId, threadId])).length > 0,
    };
};
