import type { SessionStatus } from "@os-playground/session";

import { paths } from "./paths";

/**
 * DM 스레드의 화면 규칙과 창구 부르기(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * - 오른쪽 「스레드」 곁칸은 내 답변 대기 중 · 진행 중 · 해결됨으로 나눈다. 끝난 스레드는 상태와 상관없이 해결됨이다.
 * - 본문에는 에이전트가 `dm.thread` 로 연 자리에 스레드 카드가 서고, 사람이 답에서 연 스레드는 그 답 아래 「n 답글」로 선다.
 */
export interface DmThreadRow
{
    readonly id: string;
    readonly title: string;
    readonly done: boolean;
    readonly status: SessionStatus;
    readonly replies: number;
    readonly summary: string;
    readonly turn?: number;
    readonly createdAt: string;
    readonly updatedAt: string;
}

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

export const DM_THREAD_TOOL = "mcp__os__dm_thread";

/** `dm.thread` 호출이 연 스레드. 그 도구가 아니거나 실패했거나 결과를 읽지 못하면 `undefined` 다 */
export const threadOfCall = (call: { readonly name: string; readonly output?: string; readonly status: string }): { readonly id: string; readonly title: string } | undefined =>
{
    if (call.name !== DM_THREAD_TOOL || call.status !== "succeeded" || call.output === undefined)
    {
        return undefined;
    }

    try
    {
        const parsed: unknown = JSON.parse(call.output);

        return typeof parsed === "object" && parsed !== null && "thread" in parsed && typeof parsed.thread === "string" && "title" in parsed && typeof parsed.title === "string"
            ? { id: parsed.thread, title: parsed.title }
            : undefined;
    }
    catch
    {
        return undefined;
    }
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

/** 세션 화면이 가리는 DM 의 갈래: DM 세션 · DM 스레드 · 그 밖 */
export type DmKind = { readonly kind: "none" } | { readonly kind: "dm" } | { readonly kind: "thread"; readonly parent: string; readonly title: string };

/** 세션 요약(`GET /api/sessions/[id]`)에서 DM 의 갈래를 읽는다 */
export const dmKindOf = (body: unknown): DmKind =>
{
    if (typeof body !== "object" || body === null)
    {
        return { kind: "none" };
    }

    if ("dm" in body && body.dm === true)
    {
        return { kind: "dm" };
    }

    const thread = "dmThread" in body ? body.dmThread : undefined;

    return typeof thread === "object" && thread !== null && "parent" in thread && typeof thread.parent === "string" && "title" in thread && typeof thread.title === "string"
        ? { kind: "thread", parent: thread.parent, title: thread.title }
        : { kind: "none" };
};

const isStatus = (value: unknown): value is SessionStatus => value === "starting" || value === "running" || value === "waiting" || value === "finished" || value === "failed";

const isRow = (value: unknown): value is DmThreadRow =>
    typeof value === "object" && value !== null
    && "id" in value && typeof value.id === "string" && "title" in value && typeof value.title === "string"
    && "done" in value && typeof value.done === "boolean" && "status" in value && isStatus(value.status)
    && "replies" in value && typeof value.replies === "number" && "summary" in value && typeof value.summary === "string"
    && "updatedAt" in value && typeof value.updatedAt === "string" && "createdAt" in value && typeof value.createdAt === "string";

/** 그 DM 의 스레드. 읽지 못하면 빈 목록이다 */
export const listDmThreads = async (sessionId: string): Promise<ReadonlyArray<DmThreadRow>> =>
{
    const response = await fetch(paths.sessionThreadsApi(sessionId)).catch(() => undefined);
    const body: unknown = response?.ok === true ? await response.json().catch(() => null) : null;

    return Array.isArray(body) ? body.filter(isRow) : [];
};

/** 사람이 DM 의 답에서 스레드를 연다. 연 스레드의 번호를 돌려주고, 열지 못하면 `undefined` 다 */
export const openDmThread = async (sessionId: string, text: string, turn: number): Promise<string | undefined> =>
{
    const response = await fetch(paths.sessionThreadsApi(sessionId), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, turn }) }).catch(() => undefined);
    const body: unknown = response?.ok === true ? await response.json().catch(() => null) : null;

    return typeof body === "object" && body !== null && "id" in body && typeof body.id === "string" ? body.id : undefined;
};

/** 사람의 「완료하기」. 끝냈으면 `true` 다 */
export const completeDmThread = async (threadId: string): Promise<boolean> =>
    (await fetch(paths.sessionDoneApi(threadId), { method: "POST" }).catch(() => undefined))?.ok === true;
