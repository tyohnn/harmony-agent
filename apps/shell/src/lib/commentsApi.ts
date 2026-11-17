import { Option, Schema } from "effect";

import { readAnchor, type WidgetThreadView } from "@os-playground/apps";

/**
 * 화면 댓글의 창구 답을 읽는 순수한 규칙(2026-11-09, 2a). 답은 Effect Schema 로 읽고, 고정점은 도메인의 `readAnchor` 로 다시 읽는다.
 *
 * ⚠ 읽기는 서버가(`app/(app)/sessions/_lib/loadComments.ts`), 바꾸기는 Server Action 이 한다(`(app)/_lib/commentActions.ts`, 2026-11-12). 이 모듈은 둘이 함께 쓰는 읽기 규칙만 둔다.
 *    클라이언트 모듈의 값을 서버가 읽을 수 없어 fetch 를 두지 않는다. 실패하면 창구의 해요체 문구를 그대로 돌려준다(`Sent`).
 */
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

/** 창구가 돌려준 스레드 하나. 모양이 다르거나 고정점을 읽지 못하면 `undefined` 다 */
export const threadOf = (value: unknown): WidgetThreadView | undefined =>
{
    const decoded = Schema.decodeUnknownOption(Thread)(value);
    const anchor = Option.isSome(decoded) ? readAnchor(decoded.value.anchor) : undefined;

    return Option.isSome(decoded) && anchor !== undefined ? { ...decoded.value, anchor } : undefined;
};

/** 목록 창구의 답(`{ threads }`). 읽지 못하는 스레드는 건너뛴다 */
export const threadsOf = (value: unknown): ReadonlyArray<WidgetThreadView> =>
{
    const list = typeof value === "object" && value !== null && "threads" in value && Array.isArray(value.threads) ? value.threads : [];

    return list.flatMap((each: unknown) => threadOf(each) ?? []);
};

/** 버전 창구의 답. 그 세션 댓글 줄의 지문이다 */
export const Version = Schema.Struct({ version: Schema.String });

/** 서버가 읽어 무대에 넘기는 세션의 화면 댓글(`app/(app)/sessions/_lib/loadComments.ts`). 스레드는 해결한 것까지 모두다 */
export interface CommentsSnapshot
{
    readonly threads: ReadonlyArray<WidgetThreadView>;
    /** 이 스레드 줄의 지문. 신호의 `since` 가 된다. 읽지 못했으면 없다 */
    readonly version: string | undefined;
}

/**
 * 댓글 신호(SSE)의 한 줄. 버전과 그 세션의 스레드 줄을 함께 담는다(해결한 것까지). 볼 수 없게 된 세션이면 버전이 `null` 이고 스레드는 빈 줄이다.
 *
 * ⚠ 신호가 값을 담는 이유: 받은 쪽이 따로 창구를 호출하면 턴이 끝난 직후 서버가 다시 그리는 요청들과 연결 · 서버를 두고 다퉈 에이전트의 답이 몇 초 늦게 섰다.
 *    값은 서버의 첫 읽기와 같은 창구(`GET …/comments`)의 답이라 보는 판정은 한 길이다.
 */
const Frame = Schema.Struct({ version: Schema.NullOr(Schema.String), threads: Schema.Array(Schema.Unknown) });

const decodeFrame = Schema.decodeUnknownOption(Schema.fromJsonString(Frame));

/** 신호의 줄(`data:`)을 읽는다. 모양이 다르면 `undefined` 다 */
export const commentsFrameOf = (data: string): CommentsSnapshot | undefined =>
{
    const frame = Option.getOrUndefined(decodeFrame(data));

    return frame === undefined ? undefined : { threads: threadsOf({ threads: frame.threads }), version: frame.version ?? undefined };
};

/** 신호의 줄을 짓는다. `threads` 는 목록 창구의 답(`{ threads }`)이다 */
export const commentsFrame = (version: string | undefined, listed: unknown): string =>
    JSON.stringify({ version: version ?? null, threads: typeof listed === "object" && listed !== null && "threads" in listed && Array.isArray(listed.threads) ? listed.threads : [] });

