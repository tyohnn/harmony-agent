"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { awaitingAgent, pinsOf, threadsInView, type AnchorRect, type WidgetAnchor, type WidgetPin, type WidgetThreadView } from "@os-playground/apps";

import { commentPollMs, knownVersion, refusedRead, versionChanged, watchCount, withWatch } from "@/lib/commentPoll";
import * as api from "@/lib/commentsApi";
import { useViewer } from "@/lib/useViewer";

import { useAnswerRetries } from "./useAnswerRetries";

/**
 * 무대가 든 화면 댓글의 상태(2026-11-09, 2a). 세션 하나의 스레드를 한 번에 읽어 두고, 화면마다의 댓글 모드 · 새 댓글 칸 · 연 스레드 · 보이지 않는 핀의 수를 든다.
 *
 * ⚠ 스레드는 해결한 것까지 모두 읽고 거르기는 화면에서 한다(`threadsInView`). 바꾼 뒤에는 다시 읽는다. 다른 사람이 단 댓글은 탭이 보이고 화면이 서 있는
 *    동안 몇 초마다 다시 읽어 세운다(6단계, `commentPollMs`). 몇 초마다 묻는 것은 그 세션 댓글의 버전이고, 스레드 목록은 버전이 바뀌었을 때만 읽는다
 *    (2026-11-11, `versionChanged`). 화면은 댓글 층이 설 때 `watch` 로 알리고 사라질 때 거둔다.
 * ⚠ 댓글 모드는 화면 하나에만 켠다. 다른 화면에서 켜면 앞의 화면은 꺼지고, 끄면 새 댓글 칸과 연 스레드도 닫는다.
 * ⚠ 세션이 없는 무대(드라이브에서 연 화면)는 댓글을 두지 않는다(`WidgetStage` 가 이 훅의 값을 싣지 않는다).
 * ⚠ 이 대화의 에이전트(`agent`)를 `@이름` 으로 부른 스레드는 그 세션의 차례가 도는 동안 답을 기다린다(2b, `awaitingAgent`). 차례가 끝나면(`busy` 가 바뀌면)
 *    다시 읽어 에이전트의 답을 세우고, 몇 번 읽어도 답이 없으면 답하지 못한 스레드다(`useAnswerRetries`).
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
    /** 차례가 끝났는데 에이전트가 답하지 못한 스레드인가 */
    readonly unanswered: (thread: WidgetThreadView) => boolean;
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
    /** 댓글 층이 선 화면을 센다. 돌려준 함수로 거둔다. 센 화면이 있고 탭이 보이는 동안 다시 읽는다 */
    readonly watch: (toolUseId: string) => () => void;
}

/** 탭이 보이는가(`document.visibilityState`) */
const useVisible = (): boolean =>
{
    const [visible, setVisible] = useState(true);

    useEffect(() =>
    {
        const update = (): void => setVisible(document.visibilityState === "visible");

        update();
        document.addEventListener("visibilitychange", update);

        return () => document.removeEventListener("visibilitychange", update);
    }, []);

    return visible;
};

const WIDGET_FILTER: CommentFilter = { scope: "widget", showResolved: false };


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
    const [watched, setWatched] = useState<ReadonlyMap<string, number>>(new Map());
    const [refused, setRefused] = useState(false);
    const reading = useRef(false);
    const known = useRef<string | undefined>(undefined);
    const visible = useVisible();

    /** 스레드 목록을 읽는다. 읽었는지를 돌려준다 */
    const load = useCallback(async (): Promise<boolean> =>
    {
        if (sessionId === undefined)
        {
            return false;
        }

        const got = await api.listThreads(sessionId, { resolved: true });

        if (got.ok)
        {
            // ⚠ 같은 답이면 상태를 바꾸지 않는다. 몇 초마다 다시 읽을 때 무대 전체를 다시 그리지 않게 한다
            setThreads((current) => (JSON.stringify(current) === JSON.stringify(got.value) ? current : got.value));
        }

        setRefused(!got.ok && refusedRead(got.status));

        return got.ok;
    }, [sessionId]);

    const reload = useCallback(async (): Promise<void> =>
    {
        await load();
    }, [load]);

    // 세션이 바뀌면 알던 버전을 잊는다
    useEffect(() =>
    {
        known.current = undefined;
    }, [sessionId]);

    /** 버전을 묻고 바뀌었을 때만 목록을 다시 읽는다. 버전이 거절되면(볼 수 없게 된 세션) 멈춘다 */
    const poll = useCallback(async (): Promise<void> =>
    {
        if (sessionId === undefined)
        {
            return;
        }

        const got = await api.commentsVersion(sessionId);

        if (!got.ok)
        {
            setRefused(refusedRead(got.status));

            return;
        }

        if (versionChanged(known.current, got.value))
        {
            known.current = knownVersion(known.current, got.value, await load());
        }
    }, [sessionId, load]);

    const agentName = agent?.name;
    const busy = agent?.busy === true;

    // 차례가 시작하거나 끝날 때마다 다시 읽는다
    useEffect(() =>
    {
        void reload();
    }, [reload, busy]);

    // 보는 동안 몇 초마다 버전을 묻고, 바뀌었으면 다시 읽어 다른 사람이 단 댓글을 세운다
    const pollMs = sessionId === undefined ? undefined : commentPollMs({ visible, widgets: watchCount(watched), refused });

    useEffect(() =>
    {
        if (pollMs === undefined)
        {
            return undefined;
        }

        // ⚠ 앞선 읽기가 끝나지 않았으면 건너뛴다. 늦게 온 옛 답이 새 답을 덮지 않게 한다
        const timer = setInterval(() =>
        {
            if (reading.current)
            {
                return;
            }

            reading.current = true;
            void poll().finally(() =>
            {
                reading.current = false;
            });
        }, pollMs);

        return () => clearInterval(timer);
    }, [pollMs, poll]);

    const watch = useCallback((toolUseId: string) =>
    {
        setWatched((current) => withWatch(current, toolUseId, 1));

        return () => setWatched((current) => withWatch(current, toolUseId, -1));
    }, []);

    // 차례가 끝났는데 답을 기다리는 스레드가 있으면 몇 번 더 읽는다. 다 읽고도 없으면 답하지 못한 것이다
    const { gaveUp } = useAnswerRetries(agentName !== undefined && threads.some((thread) => awaitingAgent(thread, agentName)), busy, reload);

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
            unanswered: (thread) => gaveUp && agentName !== undefined && awaitingAgent(thread, agentName),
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
            watch,
        };
    }, [sessionId, viewer, agentName, busy, gaveUp, threads, active, filter, draft, opened, offscreen, error, settle, setOffscreen, watch]);
};
