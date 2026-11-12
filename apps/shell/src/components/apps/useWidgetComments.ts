"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { awaitingAgent, pinsOf, threadsInView, type AnchorRect, type WidgetAnchor, type WidgetPin, type WidgetThreadView } from "@os-playground/apps";

import { deleteThreadAction, editCommentAction, openThreadAction, replyThreadAction, resolveThreadAction } from "@/app/(app)/_lib/commentActions";
import { answerState, liveWanted, watchCount, withWatch } from "@/lib/commentLive";
import type { CommentsSnapshot } from "@/lib/commentsApi";
import { readComments } from "@/lib/commentsRead";
import type { Sent } from "@/lib/request";
import { useViewer } from "@/lib/useViewer";

import { useAnswerWait } from "./useAnswerWait";
import { useCommentsLive } from "./useCommentsLive";

/**
 * 무대가 든 화면 댓글의 상태(2026-11-09, 2a). 세션 하나의 스레드를 한 번에 읽어 두고, 화면마다의 댓글 모드 · 새 댓글 칸 · 연 스레드 · 보이지 않는 핀의 수를 든다.
 *
 * ⚠ **스레드는 서버가 읽어 넘긴다(`server`, `sessions/_lib/loadComments.ts`, 2026-11-12).** 해결한 것까지 모두 받고 거르기는 화면에서 한다(`threadsInView`).
 *    바꾸기는 Server Action 이고(`(app)/_lib/commentActions.ts`) 끝나면 서버가 세션 화면을 다시 그려 새 스레드가 온다. 다른 사람이 단 댓글과 에이전트의 답은
 *    세션 단위 신호(`useCommentsLive`, SSE)가 알리고, 신호가 오면 댓글만 다시 읽는다(`lib/commentsRead.ts`. 세션 화면 전체를 `router.refresh()` 하면 둘레의 길까지 다시 받아 답이 늦게 선다).
 *    시계로 창구를 다시 부르지 않는다. 화면은 댓글 층이 설 때 `watch` 로 알리고 사라질 때 거둔다.
 * ⚠ 댓글 모드는 화면 하나에만 켠다. 다른 화면에서 켜면 앞의 화면은 꺼지고, 끄면 새 댓글 칸과 연 스레드도 닫는다.
 * ⚠ 세션이 없는 무대(드라이브에서 연 화면)는 댓글을 두지 않는다(`WidgetStage` 가 이 훅의 값을 싣지 않는다).
 * ⚠ 이 대화의 에이전트(`agent`)를 `@이름` 으로 부른 스레드는 그 세션의 차례가 도는 동안 답을 기다린다(2b, `awaitingAgent`). 차례가 끝나면(`busy` 가 바뀌면)
 *    답이 달리면 신호가 알려 답을 세우고, 기한(`ANSWER_WAIT_MS`) 안에 답이 없으면 답하지 못한 스레드다(`useAnswerWait` · `answerState`).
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
    /** 댓글 층이 선 화면을 센다. 돌려준 함수로 거둔다. 센 화면이 있고 탭이 보이는 동안 바뀐 신호를 받는다 */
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


export const useWidgetComments = (sessionId: string | undefined, agent: CommentAgent | undefined, server: CommentsSnapshot | undefined): CommentsHost | undefined =>
{
    const viewer = useViewer();
    const [active, setActive] = useState<string | null>(null);
    const [filter, setFilter] = useState<CommentFilter>(WIDGET_FILTER);
    const [draft, setDraft] = useState<CommentDraft | null>(null);
    const [opened, open] = useState<OpenedThread | null>(null);
    const [offscreen, setOffscreenMap] = useState<ReadonlyMap<string, number>>(new Map());
    const [error, setError] = useState<string | null>(null);
    const [watched, setWatched] = useState<ReadonlyMap<string, number>>(new Map());
    const visible = useVisible();

    // ⚠ 서버가 다시 그려도(다른 값이 바뀌어도) 스레드가 같으면 같은 배열을 쓴다. 무대 전체를 다시 그리지 않게 한다
    // ⚠ 서버가 읽어 넘긴 값(`server`)이 바뀌면(액션 뒤 · 차례가 끝난 뒤 서버가 다시 그리면) 그 값으로 바꾼다. 신호가 알려 브라우저가 다시 읽은 값도 같은 자리에 둔다
    const [snapshot, setSnapshot] = useState<CommentsSnapshot | undefined>(server);
    const [seen, setSeen] = useState(server);

    if (seen !== server)
    {
        setSeen(server);
        setSnapshot(server);
    }

    // ⚠ 같은 스레드면 같은 배열을 쓴다. 서버가 다른 값 때문에 다시 그려도 무대 전체를 다시 그리지 않게 한다
    const [threads, setThreads] = useState<ReadonlyArray<WidgetThreadView>>(snapshot?.threads ?? []);
    const incoming = snapshot?.threads;

    if (incoming !== undefined && incoming !== threads && JSON.stringify(incoming) !== JSON.stringify(threads))
    {
        setThreads(incoming);
    }

    // 보는 동안 그 세션 댓글의 바뀐 신호를 받고, 오면 댓글만 다시 읽는다
    const reread = useCallback(async (): Promise<void> =>
    {
        if (sessionId === undefined)
        {
            return;
        }

        const next = await readComments(sessionId);

        if (next !== undefined)
        {
            setSnapshot(next);
        }
    }, [sessionId]);

    useCommentsLive(sessionId, snapshot?.version, liveWanted({ visible, widgets: watchCount(watched), commenting: active !== null, version: snapshot?.version }), reread);

    const watch = useCallback((toolUseId: string) =>
    {
        setWatched((current) => withWatch(current, toolUseId, 1));

        return () => setWatched((current) => withWatch(current, toolUseId, -1));
    }, []);

    const agentName = agent?.name;
    const busy = agent?.busy === true;

    // 차례가 끝났는데 답을 기다리는 스레드가 있으면 기한을 잰다. 답이 달리면 신호가 알려 기한이 거둬지고, 기한이 지나도 없으면 답하지 못한 것이다
    const { waited } = useAnswerWait(agentName !== undefined && threads.some((thread) => awaitingAgent(thread, agentName)), busy);

    /** 바꾼 결과를 받는다. 실패하면 창구의 글을 남긴다. 스레드 목록은 액션이 서버가 다시 그리게 해서 온다 */
    const settle = useCallback(async <T,>(work: Promise<Sent<T>>): Promise<Sent<T>> =>
    {
        const got = await work;

        setError(got.ok ? null : got.error);

        return got;
    }, []);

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
            waiting: (thread) => answerState({ awaiting: agentName !== undefined && awaitingAgent(thread, agentName), busy, waited }) === "answering",
            unanswered: (thread) => answerState({ awaiting: agentName !== undefined && awaitingAgent(thread, agentName), busy, waited }) === "gave-up",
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

                const got = await settle(openThreadAction(sessionId, { toolUseId: draft.toolUseId, anchor: draft.anchor, body }));

                if (got.ok)
                {
                    setDraft(null);
                    open({ threadId: got.value.id, toolUseId: draft.toolUseId, rect: draft.rect });
                }

                return got.ok;
            },
            reply: async (threadId, body) => (await settle(replyThreadAction(threadId, body))).ok,
            edit: async (threadId, commentId, body) => (await settle(editCommentAction(threadId, commentId, body))).ok,
            resolve: async (threadId, resolved) =>
            {
                const got = await settle(resolveThreadAction(threadId, resolved));

                if (got.ok && resolved && opened?.threadId === threadId)
                {
                    open(null);
                }

                return got.ok;
            },
            remove: async (threadId) =>
            {
                const got = await settle(deleteThreadAction(threadId));

                if (got.ok && opened?.threadId === threadId)
                {
                    open(null);
                }

                return got.ok;
            },
            watch,
        };
    }, [sessionId, viewer, agentName, busy, waited, threads, active, filter, draft, opened, offscreen, error, settle, setOffscreen, watch]);
};
