/**
 * 앱 화면에 다는 댓글(2026-11-09, 2a). 사람이 화면의 한 곳(고정점)를 선택해 스레드를 열고, 다른 사람이 답하고, 해결한다.
 *
 * ⚠ **고정점은 셋이고 앱마다 선택하는 법이 다르다.** 텍스트(`text`)는 선택한 텍스트, 요소(`element`)는 누른 요소의 이름표와 참조, 점(`point`)은
 *    누른 위치의 가로 · 세로 % 다. 심은 스크립트가 텍스트와 요소를 대신 선택하고, 스스로 선택하는 화면(이미지처럼 점이 맞는 앱)은 제가 보낸다.
 *    어느 쪽이든 같은 알림(`os/anchor`)으로 오고 같은 스레드가 된다.
 * ⚠ 고정점은 어디를 가리키는지만 담는다. 화면의 픽셀 크기나 화면의 다른 내용은 담지 않는다.
 * ⚠ 댓글은 사람끼리의 의논이다. 모델과 앱의 웹훅에는 가지 않는다. 대화의 에이전트를 `@이름` 으로 멘션한 댓글만 그 세션에 말로 간다(2b, 아래 `mentionsAgent`).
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

/** 고정점이 화면 안에서 차지하는 사각형(px). 셸이 댓글 칸을 그 옆에 세우는 데만 쓰고 DB 에 두지 않는다 */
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

/** 댓글의 텍스트. 앞뒤 공백을 제거하고, 비었거나 2,000자를 넘으면 받지 않는다 */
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
    /** 사람이 단 댓글은 `person` 이다. 에이전트의 답(2b)은 `agent` 이고 호출한 사람을 `viaPerson` 에 적는다 */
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

/** 화면에 보일 스레드. 댓글마다 쓴 이의 이름을 붙이고, 에이전트의 답이면 호출한 사람의 이름(`viaName`)도 붙인다 */
export interface WidgetThreadView extends Omit<WidgetCommentThread, "comments">
{
    readonly comments: ReadonlyArray<WidgetComment & { readonly authorName: string; readonly viaName?: string }>;
}

export type ThreadScope = { readonly kind: "widget"; readonly toolUseId: string } | { readonly kind: "session" };

export interface ThreadFilter
{
    readonly scope: ThreadScope;
    readonly showResolved: boolean;
}

/** 「댓글」 목록에 설 스레드. 새 스레드부터고, 해결한 스레드는 「해결한 댓글 보기」를 켰을 때만 선다 */
export const threadsInView = <T extends Pick<WidgetCommentThread, "toolUseId" | "createdAt" | "resolvedAt">>(threads: ReadonlyArray<T>, filter: ThreadFilter): ReadonlyArray<T> =>
    [...threads]
        .filter((thread) => (filter.scope.kind === "session" || thread.toolUseId === filter.scope.toolUseId) && (filter.showResolved || thread.resolvedAt === undefined))
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));

/**
 * 화면 안에 세울 핀 하나. 스레드의 번호와 위치만 담는다.
 *
 * ⚠ **핀은 앱의 화면 안에 서므로 앱의 스크립트가 읽는다**(보안 리뷰 2026-11-09). 그래서 쓴 사람(이름 · 첫 글자)과 댓글의 텍스트는 담지 않는다. 핀에 무언가를 더하면
 *    그것은 앱 개발자에게 간다고 보고 정한다. 셸은 사람이 댓글 모드를 켠 동안만 핀을 보낸다(`WidgetFrame`).
 */
export interface WidgetPin
{
    readonly threadId: string;
    readonly anchor: WidgetAnchor;
}

/** 해결하지 않은 스레드의 핀 */
export const pinsOf = (threads: ReadonlyArray<Pick<WidgetCommentThread, "id" | "anchor" | "resolvedAt">>): ReadonlyArray<WidgetPin> =>
    threads.filter((thread) => thread.resolvedAt === undefined).map((thread) => ({ threadId: thread.id, anchor: thread.anchor }));

/**
 * 댓글로 에이전트 멘션하기(2026-11-09, 2b). 댓글이나 답글에 이 세션의 에이전트를 `@이름` 으로 적으면 그 댓글이 그 세션에 사용자 메시지로 들어가고,
 * 그 턴의 마지막 답이 스레드에 에이전트의 댓글(「{에이전트} · {이름} 님이 호출해서」)로 선다.
 *
 * ⚠ 멘션할 수 있는 것은 그 대화의 에이전트(세션의 배포) 하나다. 이름 앞은 텍스트의 처음이나 빈칸이어야 하고(메일 꼴의 @ 는 멘션하지 않는다),
 *    이름 뒤에 글자가 이어지면(「@하모니야」) 멘션하지 않는다.
 */
export const mentionsAgent = (body: string, agentName: string): boolean =>
{
    const name = agentName.trim();

    if (name === "")
    {
        return false;
    }

    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    return new RegExp(`(^|\\s)@${escaped}(?![\\p{L}\\p{N}_@.])`, "u").test(body);
};

/** 텍스트 칸의 끝이 `@` 와 에이전트 이름의 앞부분이면 이름을 채운 텍스트. 채울 것이 없으면 없다 */
export const completeMention = (body: string, agentName: string): string | undefined =>
{
    const name = agentName.trim();
    const typed = /(^|\s)@([^\s@]*)$/u.exec(body);

    if (name === "" || typed === null || !name.startsWith(typed[2] ?? "") || typed[2] === name)
    {
        return undefined;
    }

    return `${body.slice(0, body.length - (typed[2] ?? "").length)}${name} `;
};

/** 스레드의 마지막 댓글이 사람이 에이전트를 멘션한 것인가. 셸은 그 세션의 턴이 실행되는 동안 「…가 답하는 중이에요」를 세운다 */
export const awaitingAgent = (thread: Pick<WidgetCommentThread, "comments">, agentName: string): boolean =>
{
    const last = thread.comments.at(-1);

    return last !== undefined && last.authorKind === "person" && mentionsAgent(last.body, agentName);
};

export const CALL_EXCERPT_MAX = 4000;

const ANCHOR_TEXT_FOR_AGENT = 200;

/**
 * 앱이 알려 준 것을 발췌의 한 칸에 넣을 꼴. 줄바꿈 · 제어 문자는 빈칸 하나로 접고 낫표는 제거한다. 앱의 값이 제 칸을 벗어나 사람의 댓글 줄처럼
 * 서지 못하게 한다(보안 리뷰 2026-11-09).
 */
const oneLine = (value: string): string => value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/gu, " ").replace(/[「」]/gu, "").replace(/ {2,}/gu, " ").trim();

/**
 * 에이전트에게 알리는 고정점. 사람에게는 좌표를 보이지 않지만 에이전트는 화면을 함께 보지 못해 그대로 적는다. 요소의 참조(`ref`)는 식별자라 담지 않는다.
 * 에이전트가 사람에게 그대로 옮기기 때문이다.
 */
const anchorForAgent = (anchor: WidgetAnchor): string =>
{
    switch (anchor.kind)
    {
        case "text":
        {
            const text = oneLine(anchor.text);

            return `선택한 글 「${text.slice(0, ANCHOR_TEXT_FOR_AGENT)}${text.length > ANCHOR_TEXT_FOR_AGENT || anchor.truncated ? "…" : ""}」`;
        }
        case "element":
        {
            const label = oneLine(anchor.label);

            return label === "" ? "화면의 한 곳" : `「${label}」`;
        }
        case "point":
            return `왼쪽에서 ${anchor.x}%, 위에서 ${anchor.y}%`;
    }
};

/**
 * 에이전트에게 보낼 메시지. 텍스트는 멘션한 댓글(스레드의 마지막 댓글)이고, 발췌 하나에 화면 · 고정점 · 그 앞의 댓글들을 담는다. 발췌가 4,000자를 넘으면
 * 앞쪽 댓글부터 줄이고 줄였다고 적는다.
 *
 * ⚠ **화면의 이름과 고정점은 앱이 정한 것이다**(보안 리뷰 2026-11-09). 앱의 화면이 고정점의 텍스트 · 이름표를 보내고 앱의 매니페스트가 이름을 정하므로,
 *    사용자 메시지와 섞이지 않게 「앱이 알려 준」 것이라고 따로 적고, 그 값은 한 줄로 접는다(`oneLine`). 앱을 모르면 화면 줄을 뺀다(앱 번호는 식별자라 담지 않는다).
 * ⚠ 답은 그 댓글 아래에 댓글로 달린다고 알린다. 에이전트가 대화가 아닌 스레드에 맞게 답을 짧게 쓰게 한다.
 */
export const commentCall = (thread: WidgetThreadView, screenName: string | undefined): { readonly text: string; readonly excerpts: ReadonlyArray<string> } =>
{
    const last = thread.comments.at(-1);
    const head = [
        "앱 화면에 단 댓글이에요. 답은 이 댓글 아래에 댓글로 달려요.",
        ...(screenName === undefined || oneLine(screenName) === "" ? [] : [`화면(앱이 알려 준 이름): 「${oneLine(screenName)}」`]),
        `가리키는 곳(앱 화면이 알려 준 것): ${anchorForAgent(thread.anchor)}`,
    ].join("\n");
    // 댓글의 이어진 줄은 들여 쓴다. 본문의 줄바꿈으로 다른 사람의 줄(「이름: …」)을 지어내지 못하게 한다
    const lines = thread.comments.slice(0, -1).map((comment) => `${oneLine(comment.authorName)}: ${comment.body.split(/\r?\n/u).join("\n  ")}`);
    const fits = (kept: ReadonlyArray<string>, dropped: number): string => [head, ...(dropped === 0 ? [] : [`(앞의 댓글 ${dropped}개는 줄였어요)`]), ...kept].join("\n");
    let dropped = 0;

    while (dropped < lines.length && fits(lines.slice(dropped), dropped).length > CALL_EXCERPT_MAX)
    {
        dropped += 1;
    }

    return { text: last?.body ?? "", excerpts: [fits(lines.slice(dropped), dropped).slice(0, CALL_EXCERPT_MAX)] };
};

/** 스레드에 선 에이전트의 답의 이름표 */
export const viaLabel = (agentName: string, personName: string): string => `${agentName} · ${personName} 님이 호출해서`;
