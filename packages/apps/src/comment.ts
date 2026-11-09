/**
 * 앱 화면에 다는 댓글(2026-11-09, 2a). 사람이 화면의 한 자리(고정점)를 골라 스레드를 열고, 다른 사람이 답하고, 해결한다.
 *
 * ⚠ **고정점은 셋이고 앱마다 고르는 법이 다르다.** 글(`text`)은 고른 글, 요소(`element`)는 누른 요소의 이름표와 참조, 점(`point`)은
 *    누른 자리의 가로 · 세로 % 다. 심은 스크립트가 글과 요소를 대신 고르고, 스스로 고르는 화면(이미지처럼 점이 맞는 앱)은 제가 보낸다.
 *    어느 쪽이든 같은 알림(`os/anchor`)으로 오고 같은 스레드가 된다.
 * ⚠ 고정점은 어디를 가리키는지만 싣는다. 화면의 픽셀 크기나 화면의 다른 내용은 싣지 않는다.
 * ⚠ 댓글은 사람끼리의 의논이다. 모델과 앱의 웹훅에는 가지 않는다. 에이전트를 부르는 길(@에이전트)은 2b 에서 따로 연다.
 */
export type WidgetAnchor =
    | { readonly kind: "text"; readonly text: string; readonly truncated: boolean }
    | { readonly kind: "element"; readonly label: string; readonly ref: string; readonly point?: AnchorPoint }
    | { readonly kind: "point"; readonly x: number; readonly y: number };

export interface AnchorPoint
{
    readonly x: number;
    readonly y: number;
}

/** 고정점이 화면 안에서 차지하는 사각형(px). 창이 댓글 칸을 그 곁에 세우는 데만 쓰고 장부에 두지 않는다 */
export interface AnchorRect
{
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export const ANCHOR_TEXT_MAX = 4000;
export const ANCHOR_LABEL_MAX = 80;
export const ANCHOR_REF_MAX = 200;
export const COMMENT_MAX = 2000;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const percent = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;

const pointOf = (value: unknown): AnchorPoint | undefined =>
    isRecord(value) && percent(value.x) && percent(value.y) ? { x: value.x, y: value.y } : undefined;

const clip = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** 화면이 보낸 고정점을 읽는다. 모양이 틀리면 없다 */
export const readAnchor = (value: unknown): WidgetAnchor | undefined =>
{
    if (!isRecord(value))
    {
        return undefined;
    }

    switch (value.kind)
    {
        case "text":
        {
            const text = typeof value.text === "string" ? value.text.trim() : "";

            return text === "" ? undefined : { kind: "text", text: text.slice(0, ANCHOR_TEXT_MAX), truncated: text.length > ANCHOR_TEXT_MAX };
        }
        case "element":
        {
            const label = clip(value.label, ANCHOR_LABEL_MAX);
            const ref = clip(value.ref, ANCHOR_REF_MAX);
            const point = pointOf(value.point);

            return label === "" && ref === "" ? undefined : { kind: "element", label, ref, ...(point === undefined ? {} : { point }) };
        }
        case "point":
        {
            const point = pointOf(value);

            return point === undefined ? undefined : { kind: "point", ...point };
        }
        default:
            return undefined;
    }
};

/** 고정점의 사각형. 수가 아닌 칸이 있으면 없다 */
export const readAnchorRect = (value: unknown): AnchorRect | undefined =>
{
    if (!isRecord(value))
    {
        return undefined;
    }

    const { left, top, width, height } = value;

    return [left, top, width, height].every((part) => typeof part === "number" && Number.isFinite(part))
        ? { left: Number(left), top: Number(top), width: Math.max(0, Number(width)), height: Math.max(0, Number(height)) }
        : undefined;
};

export type CommentBody = { readonly ok: true; readonly body: string } | { readonly ok: false; readonly reason: string };

/** 댓글의 글. 앞뒤 공백을 걷고, 비었거나 2,000자를 넘으면 받지 않는다 */
export const readCommentBody = (value: unknown): CommentBody =>
{
    const body = typeof value === "string" ? value.trim() : "";

    if (body === "")
    {
        return { ok: false, reason: "댓글을 적어 주세요." };
    }

    return body.length > COMMENT_MAX ? { ok: false, reason: `댓글은 ${COMMENT_MAX.toLocaleString("ko-KR")}자까지 쓸 수 있어요.` } : { ok: true, body };
};

export interface WidgetComment
{
    readonly id: string;
    readonly threadId: string;
    /** 2a 에서는 늘 사람이다. 에이전트의 답(2b)은 `agent` 이고 부른 사람을 `viaPerson` 에 적는다 */
    readonly authorKind: "person" | "agent";
    readonly authorId: string;
    readonly viaPerson?: string;
    readonly body: string;
    readonly createdAt: string;
    readonly editedAt?: string;
}

/** 스레드 하나. 세션 안의 화면(도구 호출 번호) 하나에 붙고, 댓글은 단 차례대로다 */
export interface WidgetCommentThread
{
    readonly id: string;
    readonly sessionId: string;
    readonly toolUseId: string;
    readonly appId: string;
    readonly anchor: WidgetAnchor;
    readonly createdBy: string;
    readonly createdAt: string;
    readonly resolvedAt?: string;
    readonly resolvedBy?: string;
    readonly comments: ReadonlyArray<WidgetComment>;
}

/** 화면에 보일 스레드. 댓글마다 쓴 이의 이름을 붙인다 */
export interface WidgetThreadView extends Omit<WidgetCommentThread, "comments">
{
    readonly comments: ReadonlyArray<WidgetComment & { readonly authorName: string }>;
}

export type ThreadScope = { readonly kind: "widget"; readonly toolUseId: string } | { readonly kind: "session" };

export interface ThreadFilter
{
    readonly scope: ThreadScope;
    readonly showResolved: boolean;
}

/** 「전체 댓글」에 설 스레드. 새 스레드부터고, 해결한 스레드는 「해결됨 표시」를 켰을 때만 선다 */
export const threadsInView = <T extends Pick<WidgetCommentThread, "toolUseId" | "createdAt" | "resolvedAt">>(threads: ReadonlyArray<T>, filter: ThreadFilter): ReadonlyArray<T> =>
    [...threads]
        .filter((thread) => (filter.scope.kind === "session" || thread.toolUseId === filter.scope.toolUseId) && (filter.showResolved || thread.resolvedAt === undefined))
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));

/** 화면 안에 세울 핀 하나. 얼굴은 이름의 첫 글자다 */
export interface WidgetPin
{
    readonly threadId: string;
    readonly anchor: WidgetAnchor;
    readonly faces: ReadonlyArray<string>;
}

const PIN_FACES = 2;

/** 해결하지 않은 스레드의 핀. 얼굴은 댓글을 단 사람 차례로 둘까지다 */
export const pinsOf = (threads: ReadonlyArray<WidgetThreadView>): ReadonlyArray<WidgetPin> =>
    threads
        .filter((thread) => thread.resolvedAt === undefined)
        .map((thread) =>
        {
            const authors = [...new Map(thread.comments.map((comment) => [`${comment.authorKind}:${comment.authorId}`, comment.authorName])).values()];

            return { threadId: thread.id, anchor: thread.anchor, faces: authors.slice(0, PIN_FACES).map((name) => Array.from(name.trim())[0] ?? "?") };
        });
