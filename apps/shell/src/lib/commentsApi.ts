import { Option, Schema } from "effect";

import { readAnchor, type WidgetAnchor, type WidgetThreadView } from "@os-playground/apps";

import { paths } from "./paths";

/**
 * 화면 댓글의 창구를 부르는 길(2026-11-09, 2a). 답은 Effect Schema 로 읽고, 고정점은 도메인의 `readAnchor` 로 다시 읽는다.
 *
 * ⚠ 실패하면 창구의 해요체 글을 그대로 돌려준다. 볼 수 없는 세션은 「댓글을 찾을 수 없어요.」다.
 */
export type CommentResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string; readonly status?: number };

const Comment = Schema.Struct({
    id: Schema.String,
    threadId: Schema.String,
    authorKind: Schema.Literals(["person", "agent"]),
    authorId: Schema.String,
    authorName: Schema.String,
    viaPerson: Schema.optionalKey(Schema.String),
    viaName: Schema.optionalKey(Schema.String),
    body: Schema.String,
    createdAt: Schema.String,
    editedAt: Schema.optionalKey(Schema.String),
});

const Thread = Schema.Struct({
    id: Schema.String,
    sessionId: Schema.String,
    toolUseId: Schema.String,
    appId: Schema.String,
    anchor: Schema.Unknown,
    createdBy: Schema.String,
    createdAt: Schema.String,
    resolvedAt: Schema.optionalKey(Schema.String),
    resolvedBy: Schema.optionalKey(Schema.String),
    comments: Schema.Array(Comment),
});

const threadOf = (value: unknown): WidgetThreadView | undefined =>
{
    const decoded = Schema.decodeUnknownOption(Thread)(value);
    const anchor = Option.isSome(decoded) ? readAnchor(decoded.value.anchor) : undefined;

    return Option.isSome(decoded) && anchor !== undefined ? { ...decoded.value, anchor } : undefined;
};

const FAILED = "댓글을 처리하지 못했어요. 잠시 뒤 다시 해 주세요.";

const call = async (url: string, init?: RequestInit): Promise<CommentResult<unknown>> =>
{
    try
    {
        const response = await fetch(url, init);
        const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
        const error = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string" ? body.error : FAILED;

        return response.ok ? { ok: true, value: body } : { ok: false, error, status: response.status };
    }
    catch
    {
        return { ok: false, error: FAILED };
    }
};

const send = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const one = async (url: string, init: RequestInit): Promise<CommentResult<WidgetThreadView>> =>
{
    const got = await call(url, init);
    const thread = got.ok ? threadOf(got.value) : undefined;

    return got.ok ? (thread === undefined ? { ok: false, error: FAILED } : { ok: true, value: thread }) : got;
};

/** 그 세션의 스레드. `toolUseId` 를 주면 그 화면의 것만, `resolved` 면 해결한 것도 */
export const listThreads = async (sessionId: string, options: { readonly toolUseId?: string; readonly resolved?: boolean } = {}): Promise<CommentResult<ReadonlyArray<WidgetThreadView>>> =>
{
    const query = new URLSearchParams({ ...(options.toolUseId === undefined ? {} : { widget: options.toolUseId }), ...(options.resolved === true ? { resolved: "1" } : {}) });
    const got = await call(`${paths.sessionCommentsApi(sessionId)}?${query.toString()}`);
    const list = got.ok && typeof got.value === "object" && got.value !== null && "threads" in got.value && Array.isArray(got.value.threads) ? got.value.threads : [];

    return got.ok ? { ok: true, value: list.flatMap((value: unknown) => threadOf(value) ?? []) } : got;
};

const Version = Schema.Struct({ version: Schema.String });

/** 그 세션 댓글의 버전. 보는 동안 몇 초마다 묻고, 바뀌었을 때만 `listThreads` 로 다시 읽는다 */
export const commentsVersion = async (sessionId: string): Promise<CommentResult<string>> =>
{
    const got = await call(paths.sessionCommentsVersionApi(sessionId));
    const decoded = got.ok ? Schema.decodeUnknownOption(Version)(got.value) : Option.none();

    return got.ok ? (Option.isSome(decoded) ? { ok: true, value: decoded.value.version } : { ok: false, error: FAILED }) : got;
};

export const openThread = (sessionId: string, input: { readonly toolUseId: string; readonly anchor: WidgetAnchor; readonly body: string }): Promise<CommentResult<WidgetThreadView>> =>
    one(paths.sessionCommentsApi(sessionId), send("POST", input));

export const replyThread = (threadId: string, body: string): Promise<CommentResult<WidgetThreadView>> => one(paths.commentRepliesApi(threadId), send("POST", { body }));

export const editComment = (threadId: string, commentId: string, body: string): Promise<CommentResult<WidgetThreadView>> => one(paths.commentApi(threadId, commentId), send("PATCH", { body }));

export const resolveThread = (threadId: string, resolved: boolean): Promise<CommentResult<WidgetThreadView>> => one(paths.commentThreadApi(threadId), send("PATCH", { resolved }));

export const deleteThread = async (threadId: string): Promise<CommentResult<true>> =>
{
    const got = await call(paths.commentThreadApi(threadId), { method: "DELETE" });

    return got.ok ? { ok: true, value: true } : got;
};
