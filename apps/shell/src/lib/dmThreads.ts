import { Option, Schema } from "effect";

/**
 * DM 스레드의 화면 규칙(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * - 오른쪽 「스레드」 사이드 패널은 내 답변 대기 중 · 진행 중 · 해결됨으로 나눈다. 끝난 스레드는 상태와 상관없이 해결됨이다.
 * - 본문에는 에이전트가 `thread.open` 으로 연 위치에 스레드 카드가 서고, 사람이 답에서 연 스레드는 그 답 아래 「n 답글」로 선다.
 */
/** 창구(`GET /api/sessions/[id]/threads`)가 주는 스레드 한 줄. 커널의 `DmThreadSummary` 와 같은 모양이다 */
export const DmThreadRow = Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    done: Schema.Boolean,
    status: Schema.Literals(["starting", "running", "waiting", "finished", "failed"]),
    replies: Schema.Number,
    summary: Schema.String,
    turn: Schema.optionalKey(Schema.Number),
    createdAt: Schema.String,
    updatedAt: Schema.String,
});

export type DmThreadRow = typeof DmThreadRow.Type;

export interface ThreadGroups
{
    readonly waiting: ReadonlyArray<DmThreadRow>;
    readonly running: ReadonlyArray<DmThreadRow>;
    readonly done: ReadonlyArray<DmThreadRow>;
}

const latestFirst = (left: DmThreadRow, right: DmThreadRow): number => right.updatedAt.localeCompare(left.updatedAt);

export const threadGroups = (threads: ReadonlyArray<DmThreadRow>): ThreadGroups =>
{
    const sorted = [...threads].sort(latestFirst);

    return {
        waiting: sorted.filter((thread) => !thread.done && thread.status !== "running" && thread.status !== "starting"),
        running: sorted.filter((thread) => !thread.done && (thread.status === "running" || thread.status === "starting")),
        done: sorted.filter((thread) => thread.done),
    };
};

export const THREAD_OPEN_TOOL = "mcp__os__thread_open";

/** DM 에서 연 `thread.open` 의 결과 문자열(JSON). 채널에서 연 결과는 모양이 달라 카드가 아니다 */
const decodeOpened = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ thread: Schema.String, title: Schema.String })));

/** DM 에서 `thread.open` 호출이 연 스레드. 그 도구가 아니거나 실패했거나 결과를 읽지 못하면 `undefined` 다 */
export const threadOfCall = (call: { readonly name: string; readonly output?: string; readonly status: string }): { readonly id: string; readonly title: string } | undefined =>
{
    if (call.name !== THREAD_OPEN_TOOL || call.status !== "succeeded" || call.output === undefined)
    {
        return undefined;
    }

    return Option.getOrUndefined(Option.map(decodeOpened(call.output), (opened) => ({ id: opened.thread, title: opened.title })));
};

/** 사람이 답에서 연 스레드를 그 답의 차례로 모은다. 답글 수는 그 스레드들의 답글을 더한 것이다 */
export const repliesByTurn = (threads: ReadonlyArray<DmThreadRow>): ReadonlyMap<number, { readonly count: number; readonly threads: ReadonlyArray<string> }> =>
{
    const map = new Map<number, { count: number; threads: Array<string> }>();

    for (const thread of threads)
    {
        if (thread.turn === undefined)
        {
            continue;
        }

        const entry = map.get(thread.turn) ?? { count: 0, threads: [] };

        entry.count += thread.replies;
        entry.threads.push(thread.id);
        map.set(thread.turn, entry);
    }

    return map;
};

/** 세션 화면이 가리는 DM 의 종류: DM 세션 · DM 스레드 · 그 밖 */
export type DmKind = { readonly kind: "none" } | { readonly kind: "dm" } | { readonly kind: "thread"; readonly parent: string; readonly title: string };

/** 세션 요약(`GET /api/sessions/[id]`)에서 DM 의 종류를 읽는다 */
const SummaryKind = Schema.Struct({
    dm: Schema.optionalKey(Schema.Boolean),
    dmThread: Schema.optionalKey(Schema.Struct({ parent: Schema.String, title: Schema.String })),
});

const decodeKind = Schema.decodeUnknownOption(SummaryKind);

export const dmKindOf = (body: unknown): DmKind =>
{
    const found = Option.getOrUndefined(decodeKind(body));

    if (found?.dm === true)
    {
        return { kind: "dm" };
    }

    return found?.dmThread === undefined ? { kind: "none" } : { kind: "thread", parent: found.dmThread.parent, title: found.dmThread.title };
};

/** 창구(`GET /api/sessions/[id]/threads`)의 몸. 페이지가 서버에서 읽어 화면에 값으로 넘긴다(`sessions/_lib/loadSession.ts`) */
export const DmThreadRows = Schema.Array(DmThreadRow);
