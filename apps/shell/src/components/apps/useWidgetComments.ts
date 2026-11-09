"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { awaitingAgent, pinsOf, threadsInView, type AnchorRect, type WidgetAnchor, type WidgetPin, type WidgetThreadView } from "@os-playground/apps";

import * as api from "@/lib/commentsApi";
import { useViewer } from "@/lib/useViewer";

/**
 * 무대가 든 화면 댓글의 상태(2026-11-09, 2a). 세션 하나의 스레드를 한 번에 읽어 두고, 화면마다의 댓글 모드 · 새 댓글 칸 · 연 스레드 · 보이지 않는 핀의 수를 든다.
 *
 * ⚠ 스레드는 해결한 것까지 모두 읽고 거르기는 화면에서 한다(`threadsInView`). 바꾼 뒤에는 다시 읽는다. 다른 사람이 단 댓글은 다시 읽을 때 보인다.
 * ⚠ 댓글 모드는 화면 하나에만 켠다. 다른 화면에서 켜면 앞의 화면은 꺼지고, 끄면 새 댓글 칸과 연 스레드도 닫는다.
 * ⚠ 세션이 없는 무대(드라이브에서 연 화면)는 댓글을 두지 않는다(`WidgetStage` 가 이 훅의 값을 싣지 않는다).
 * ⚠ 이 대화의 에이전트(`agent`)를 `@이름` 으로 부른 스레드는 그 세션의 차례가 도는 동안 답을 기다린다(2b, `awaitingAgent`). 차례가 끝나면(`busy` 가 바뀌면)
 *    다시 읽어 에이전트의 답을 세운다.
 */
export interface CommentAgent
{
    readonly name: string;
    readonly busy: boolean;
}

export interface CommentDraft
{
    readonly toolUseId: string;
    readonly anchor: WidgetAnchor;
    readonly rect: AnchorRect;
}

export interface OpenedThread
{
    readonly threadId: string;
    readonly toolUseId: string;
    readonly rect?: AnchorRect;
}

export interface CommentFilter
{
    readonly scope: "widget" | "session";
    readonly showResolved: boolean;
}

export interface CommentsHost
{
    readonly viewer: string | undefined;
    /** 이 대화의 에이전트 이름. 댓글 칸이 `@` 뒤에 채워 준다 */
    readonly agentName: string | undefined;
    /** 에이전트의 답을 기다리는 스레드인가 */
    readonly waiting: (thread: WidgetThreadView) => boolean;
    readonly modeOf: (toolUseId: string) => boolean;
    readonly toggle: (toolUseId: string) => void;
    /** 화면 하나에 설 핀. 해결하지 않은 스레드의 것이다 */
    readonly pinsFor: (toolUseId: string) => ReadonlyArray<WidgetPin>;
    /** 「댓글」 목록에 설 스레드 */
    readonly listFor: (toolUseId: string) => ReadonlyArray<WidgetThreadView>;
    readonly thread: (threadId: string) => WidgetThreadView | undefined;
    readonly filter: CommentFilter;
    readonly setFilter: (filter: CommentFilter) => void;
    readonly draft: CommentDraft | null;
    readonly setDraft: (draft: CommentDraft | null) => void;
    readonly opened: OpenedThread | null;
    readonly open: (opened: OpenedThread | null) => void;
    readonly offscreenOf: (toolUseId: string) => number;
    readonly setOffscreen: (toolUseId: string, count: number) => void;
    readonly error: string | null;
    /** 새 댓글 칸의 글로 스레드를 연다. 열리면 그 스레드를 연 채로 둔다 */
    readonly submit: (body: string) => Promise<boolean>;
    readonly reply: (threadId: string, body: string) => Promise<boolean>;
    readonly edit: (threadId: string, commentId: string, body: string) => Promise<boolean>;
    readonly resolve: (threadId: string, resolved: boolean) => Promise<boolean>;
    readonly remove: (threadId: string) => Promise<boolean>;
}

const WIDGET_FILTER: CommentFilter = { scope: "widget", showResolved: false };

/** 차례가 끝난 뒤 에이전트의 답을 다시 읽는 간격(ms) */
const ANSWER_RETRIES: ReadonlyArray<number> = [300, 1000, 2000, 4000];

export const useWidgetComments = (sessionId: string | undefined, agent?: CommentAgent): CommentsHost | undefined =>
{
    const viewer = useViewer();
    const [threads, setThreads] = useState<ReadonlyArray<WidgetThreadView>>([]);
    const [active, setActive] = useState<string | null>(null);
    const [filter, setFilter] = useState<CommentFilter>(WIDGET_FILTER);
    const [draft, setDraft] = useState<CommentDraft | null>(null);
    const [opened, open] = useState<OpenedThread | null>(null);
    const [offscreen, setOffscreenMap] = useState<ReadonlyMap<string, number>>(new Map());
    const [error, setError] = useState<string | null>(null);

    const reload = useCallback(async (): Promise<void> =>
    {
        if (sessionId === undefined)
        {
            return;
        }

        const got = await api.listThreads(sessionId, { resolved: true });

        if (got.ok)
        {
            setThreads(got.value);
        }
    }, [sessionId]);

    const agentName = agent?.name;
    const busy = agent?.busy === true;

    // 차례가 시작하거나 끝날 때마다 다시 읽는다
    useEffect(() =>
    {
        void reload();
    }, [reload, busy]);

    // ⚠ 커널은 차례가 끝났다는 사건을 낸 뒤에 답을 스레드에 단다(`turns.ts` 의 차례 끝). 그래서 차례가 끝났는데 아직 답을 기다리는 스레드가 있으면
    //    잠시 뒤 몇 번 더 읽는다. 실패한 차례는 답이 오지 않으므로 몇 번에서 멈춘다
    const awaiting = !busy && agentName !== undefined && threads.some((thread) => awaitingAgent(thread, agentName));
    const [retries, setRetries] = useState(0);

    useEffect(() =>
    {
        setRetries(0);
    }, [busy]);

    useEffect(() =>
    {
        if (!awaiting || retries >= ANSWER_RETRIES.length)
        {
            return undefined;
        }

        const timer = setTimeout(() =>
        {
            setRetries((count) => count + 1);
            void reload();
        }, ANSWER_RETRIES[retries]);

        return () => clearTimeout(timer);
    }, [awaiting, retries, reload]);

    /** 바꾸고 다시 읽는다. 실패하면 창구의 글을 남긴다 */
    const settle = useCallback(async <T,>(work: Promise<api.CommentResult<T>>): Promise<api.CommentResult<T>> =>
    {
        const got = await work;

        setError(got.ok ? null : got.error);
        await reload();

        return got;
    }, [reload]);

    const setOffscreen = useCallback((toolUseId: string, count: number) => setOffscreenMap((current) =>
    {
        if (current.get(toolUseId) === count)
        {
            return current;
        }

        return new Map([...current, [toolUseId, count]]);
    }), []);

    return useMemo<CommentsHost | undefined>(() =>
    {
        if (sessionId === undefined)
        {
            return undefined;
        }

        const unresolved = (toolUseId: string): ReadonlyArray<WidgetThreadView> => threadsInView(threads, { scope: { kind: "widget", toolUseId }, showResolved: false });

        return {
            viewer,
            agentName,
            waiting: (thread) => busy && agentName !== undefined && awaitingAgent(thread, agentName),
            modeOf: (toolUseId) => active === toolUseId,
            toggle: (toolUseId) =>
            {
                const on = active !== toolUseId;

                setActive(on ? toolUseId : null);
                setDraft(null);
                open(null);
                setError(null);
            },
            pinsFor: (toolUseId) => pinsOf(unresolved(toolUseId)),
            listFor: (toolUseId) => threadsInView(threads, { scope: filter.scope === "widget" ? { kind: "widget", toolUseId } : { kind: "session" }, showResolved: filter.showResolved }),
            thread: (threadId) => threads.find((thread) => thread.id === threadId),
            filter,
            setFilter,
            draft,
            setDraft: (next) =>
            {
                setDraft(next);
                setError(null);

                if (next !== null)
                {
                    open(null);
                }
            },
            opened,
            open: (next) =>
            {
                open(next);

                if (next !== null)
                {
                    setDraft(null);
                }
            },
            offscreenOf: (toolUseId) => offscreen.get(toolUseId) ?? 0,
            setOffscreen,
            error,
            submit: async (body) =>
            {
                if (draft === null)
                {
                    return false;
                }

                const got = await settle(api.openThread(sessionId, { toolUseId: draft.toolUseId, anchor: draft.anchor, body }));

                if (got.ok)
                {
                    setDraft(null);
                    open({ threadId: got.value.id, toolUseId: draft.toolUseId, rect: draft.rect });
                }

                return got.ok;
            },
            reply: async (threadId, body) => (await settle(api.replyThread(threadId, body))).ok,
            edit: async (threadId, commentId, body) => (await settle(api.editComment(threadId, commentId, body))).ok,
            resolve: async (threadId, resolved) =>
            {
                const got = await settle(api.resolveThread(threadId, resolved));

                if (got.ok && resolved && opened?.threadId === threadId)
                {
                    open(null);
                }

                return got.ok;
            },
            remove: async (threadId) =>
            {
                const got = await settle(api.deleteThread(threadId));

                if (got.ok && opened?.threadId === threadId)
                {
                    open(null);
                }

                return got.ok;
            },
        };
    }, [sessionId, viewer, agentName, busy, threads, active, filter, draft, opened, offscreen, error, settle, setOffscreen]);
};
