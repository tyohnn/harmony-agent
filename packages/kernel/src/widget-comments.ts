import { createHash, randomUUID } from "node:crypto";

import { canCallAgents } from "@os-playground/agents";
import { readAnchor, readCommentBody, threadsInView, type ThreadScope, type WidgetCommentThread, type WidgetThreadView } from "@os-playground/apps";
import type { SessionEvent } from "@os-playground/session";

import { rosterOf, seatOf } from "./access";
import { personOf, type KernelConfig } from "./config";
import { loadSession, type LiveSession } from "./registry";
import { callFromComment } from "./widget-comment-calls";

/**
 * 앱 화면에 다는 댓글(2026-11-09, 2a, `docs/decisions/2026-11-09-앱-화면의-댓글은-세션을-보는-사람이-함께-보는-스레드다.md`).
 *
 * ⚠ **스레드는 그 세션을 볼 수 있는 사람이 함께 본다.** 세션을 읽는 길(`loadSession`)이 판정을 맡으므로, 볼 수 없는 세션(남의 DM · 비공개 채널 ·
 *    다른 조직)은 목록에도 없고 모든 일이 `missing` 이다. 거부와 부재를 구분하지 않는다.
 * ⚠ **어느 앱의 화면인지는 DB 가 정한다.** 그 세션의 `app.widget` 이벤트에서 앱을 찾고, 그 세션에 없는 화면에는 스레드를 열지 않는다.
 * ⚠ **쓰기는 채널의 구성원만 한다.** 채널에 선 세션이면 스레드를 열고 답하고 해결하는 일은 그 채널의 구성원만 한다(`forbidden`, 도메인의 `canCallAgents`).
 *    채널 본문에 말을 남기는 것과 같은 규칙이다. 읽기는 그 세션을 보는 누구나 한다(보안 리뷰 2026-11-09).
 * ⚠ 댓글은 쓴 사람만 고치고, 스레드는 첫 댓글을 쓴 사람만 삭제한다(`forbidden`). 해결과 다시 열기는 그 세션을 보는 구성원 누구나 한다.
 * ⚠ **댓글은 DB 에만 남는다.** 세션의 이벤트로 적지 않으므로 모델과 앱의 웹훅에 가지 않는다. 다만 이 세션의 에이전트를 `@이름` 으로 멘션한 댓글은
 *    그 세션에 말로 들어간다(2b, `widget-comment-calls.ts`).
 * ⚠ 사람만 댓글을 단다. 시스템이나 에이전트의 부름은 `missing` 이다.
 */
export type CommentFailure = "missing" | "forbidden" | "invalid";

export type CommentOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: CommentFailure; readonly message?: string };

const fail = (reason: CommentFailure, message?: string): CommentOutcome<never> => ({ ok: false, reason, ...(message === undefined ? {} : { message }) });

const widgetIn = (session: LiveSession, toolUseId: string): Extract<SessionEvent, { kind: "app.widget" }> | undefined =>
    session.events
        .map((timed) => timed.event)
        .find((event): event is Extract<SessionEvent, { kind: "app.widget" }> => event.kind === "app.widget" && event.toolUseId === toolUseId);

/** 댓글마다 쓴 이의 이름을 붙인다. 에이전트의 답은 배포된 에이전트의 이름과 호출한 사람의 이름이다. 조직에서 빠진 사람은 「알 수 없는 사람」이다 */
const viewsOf = async (threads: ReadonlyArray<WidgetCommentThread>, config: KernelConfig): Promise<ReadonlyArray<WidgetThreadView>> =>
{
    if (threads.length === 0)
    {
        return [];
    }

    const agents = threads.some((thread) => thread.comments.some((comment) => comment.authorKind === "agent"));
    const [members, instances] = await Promise.all([config.store.listMembers(config.tenantId), agents ? config.store.listAgentInstances(config.tenantId) : Promise.resolve([])]);
    const people = new Map(members.map((member) => [member.userId, member.name ?? ""]));
    const deployments = new Map(instances.map((instance) => [instance.id, instance.name]));
    const nameOf = (kind: "person" | "agent", id: string): string => (kind === "agent" ? deployments.get(id) : people.get(id)) || (kind === "agent" ? "에이전트" : "알 수 없는 사람");

    return threads.map((thread) => ({
        ...thread,
        comments: thread.comments.map((comment) => ({
            ...comment,
            authorName: nameOf(comment.authorKind, comment.authorId),
            ...(comment.viaPerson === undefined ? {} : { viaName: nameOf("person", comment.viaPerson) }),
        })),
    }));
};

const NOT_MEMBER = "채널에 들어와야 댓글을 남길 수 있어요.";

const VIEW_ONLY = "프로젝트를 만든 사람만 댓글을 남길 수 있어요.";

/**
 * 그 세션에 댓글을 쓸 수 없는 이유. 쓸 수 있으면 `undefined` 다. 채널에 선 세션이면 그 채널의 구성원이어야 하고, 프로젝트 채널은 만든 사람만 쓴다
 * (2026-11-18, 도메인의 `canCallAgents`)
 */
const writeRefusal = async (sessionId: string, config: KernelConfig): Promise<string | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const seat = record === undefined ? undefined : await seatOf(record, config);

    if (seat === undefined)
    {
        return NOT_MEMBER;
    }

    return seat.channel === undefined || canCallAgents(config.principal, seat.channel, await rosterOf(config)) ? undefined : seat.channel.kind === "project" ? VIEW_ONLY : NOT_MEMBER;
};

/** 번호의 스레드와, 호출한 사람이 그 세션을 볼 수 있을 때만 그 세션 */
const threadSeen = async (threadId: string, config: KernelConfig): Promise<WidgetCommentThread | undefined> =>
{
    const thread = await config.store.getWidgetThread(config.tenantId, threadId);

    return thread === undefined || personOf(config) === undefined || (await loadSession(thread.sessionId, config)) === undefined ? undefined : thread;
};

const single = async (thread: WidgetCommentThread | undefined, config: KernelConfig): Promise<CommentOutcome<WidgetThreadView>> =>
{
    const [view] = thread === undefined ? [] : await viewsOf([thread], config);

    return view === undefined ? fail("missing") : { ok: true, value: view };
};

/**
 * 남긴 댓글이 이 세션의 에이전트를 멘션하면 그 세션에 말로 보낸다(2b). 호출하지 못해도 댓글은 남는다. 보내지 못한 이유는 서버의 기록에만 적는다.
 */
const calledAfter = async (outcome: CommentOutcome<WidgetThreadView>, config: KernelConfig): Promise<CommentOutcome<WidgetThreadView>> =>
{
    if (outcome.ok)
    {
        await callFromComment(outcome.value, config).catch((error: unknown) => console.error(`[kernel] 댓글에서 에이전트를 멘션하지 못했어요(${outcome.value.id})`, error));
    }

    return outcome;
};

export interface ThreadListQuery
{
    readonly scope: ThreadScope;
    readonly showResolved: boolean;
}

/** 그 세션(이나 그 화면)의 스레드. 새 것부터다. 볼 수 없는 세션이면 `undefined` 다 */
export const widgetThreads = async (sessionId: string, query: ThreadListQuery, config: KernelConfig): Promise<ReadonlyArray<WidgetThreadView> | undefined> =>
{
    if (personOf(config) === undefined || (await loadSession(sessionId, config)) === undefined)
    {
        return undefined;
    }

    const threads = await config.store.listWidgetThreads(config.tenantId, {
        sessionId,
        ...(query.scope.kind === "widget" ? { toolUseId: query.scope.toolUseId } : {}),
        ...(query.showResolved ? {} : { resolved: false }),
    });

    return threadsInView(await viewsOf(threads, config), query);
};

/** 스레드 줄의 지문. 번호 차례로 세워 DB 가 돌려준 턴과 상관없이 같은 줄이면 같은 값이다 */
const fingerprint = (threads: ReadonlyArray<WidgetCommentThread>): string =>
    createHash("sha256")
        .update(JSON.stringify([...threads].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))))
        .digest("base64url")
        .slice(0, 22);

/** 스레드가 하나도 없는 세션의 버전. 서버의 첫 읽기가 이 값이면 스레드 목록을 읽지 않는다 */
export const EMPTY_COMMENTS_VERSION = fingerprint([]);

/**
 * 그 세션 댓글의 버전(2026-11-11, `docs/decisions/2026-11-11-화면-댓글은-버전을-먼저-묻고-바뀌었을-때만-다시-읽는다.md`). 창은 보는 동안 이 값만 묻고
 * 바뀌었을 때만 스레드 목록을 다시 읽는다. 볼 수 없는 세션이면 `undefined` 다.
 *
 * ⚠ 보기 판정은 스레드 목록(`widgetThreads`)과 같은 길(`loadSession`)을 지난다. 버전으로 남의 대화에 댓글이 늘었는지 엿보지 못한다.
 * ⚠ 값은 해결한 것까지 그 세션의 스레드 줄 모두(댓글 · 글 · 고친 때 · 해결)의 지문이다. Store 포트를 더하지 않고 같은 목록 읽기로 센다.
 *    이름을 붙이지 않아(`viewsOf`) 구성원 · 배포된 에이전트 목록은 읽지 않는다. 그래서 구성원의 이름만 바뀌면 버전은 그대로다.
 */
export const widgetCommentsVersion = async (sessionId: string, config: KernelConfig): Promise<string | undefined> =>
{
    if (personOf(config) === undefined || (await loadSession(sessionId, config)) === undefined)
    {
        return undefined;
    }

    return fingerprint(await config.store.listWidgetThreads(config.tenantId, { sessionId }));
};

/** 그 세션의 화면 한 자리에 스레드를 연다 */
export const openThread = async (sessionId: string, toolUseId: string, input: { readonly anchor: unknown; readonly body: unknown }, config: KernelConfig, now: Date = new Date()): Promise<CommentOutcome<WidgetThreadView>> =>
{
    const person = personOf(config);
    const session = person === undefined ? undefined : await loadSession(sessionId, config);
    const widget = session === undefined ? undefined : widgetIn(session, toolUseId);

    if (person === undefined || widget === undefined)
    {
        return fail("missing");
    }

    const refused = await writeRefusal(sessionId, config);

    if (refused !== undefined)
    {
        return fail("forbidden", refused);
    }

    const anchor = readAnchor(input.anchor);
    const body = readCommentBody(input.body);

    if (anchor === undefined)
    {
        return fail("invalid", "댓글을 달 자리를 다시 선택해 주세요.");
    }

    if (!body.ok)
    {
        return fail("invalid", body.reason);
    }

    const opened = await config.store.openWidgetThread(config.tenantId, {
        id: randomUUID(),
        sessionId,
        toolUseId,
        appId: widget.appId,
        anchor,
        createdBy: person.userId,
        commentId: randomUUID(),
        body: body.body,
        now: now.toISOString(),
    });

    return calledAfter(await single(opened, config), config);
};

/** 스레드에 답한다 */
export const replyThread = async (threadId: string, input: { readonly body: unknown }, config: KernelConfig, now: Date = new Date()): Promise<CommentOutcome<WidgetThreadView>> =>
{
    const person = personOf(config);
    const thread = await threadSeen(threadId, config);

    if (person === undefined || thread === undefined)
    {
        return fail("missing");
    }

    const refused = await writeRefusal(thread.sessionId, config);

    if (refused !== undefined)
    {
        return fail("forbidden", refused);
    }

    const body = readCommentBody(input.body);

    if (!body.ok)
    {
        return fail("invalid", body.reason);
    }

    const added = await config.store.addWidgetComment(config.tenantId, { id: randomUUID(), threadId, authorKind: "person", authorId: person.userId, body: body.body, now: now.toISOString() });

    return added === undefined ? fail("missing") : calledAfter(await single(await config.store.getWidgetThread(config.tenantId, threadId), config), config);
};

/** 제 댓글을 고친다. 남의 댓글은 `forbidden` 이다 */
export const editComment = async (threadId: string, commentId: string, input: { readonly body: unknown }, config: KernelConfig, now: Date = new Date()): Promise<CommentOutcome<WidgetThreadView>> =>
{
    const person = personOf(config);
    const thread = await threadSeen(threadId, config);
    const comment = thread?.comments.find((each) => each.id === commentId);

    if (person === undefined || comment === undefined)
    {
        return fail("missing");
    }

    if (comment.authorKind !== "person" || comment.authorId !== person.userId)
    {
        return fail("forbidden", "내가 쓴 댓글만 고칠 수 있어요.");
    }

    const body = readCommentBody(input.body);

    if (!body.ok)
    {
        return fail("invalid", body.reason);
    }

    await config.store.editWidgetComment(config.tenantId, { threadId, commentId, body: body.body, now: now.toISOString() });

    return single(await config.store.getWidgetThread(config.tenantId, threadId), config);
};

/** 스레드를 해결하거나 다시 연다. 그 세션을 보는 누구나 한다 */
export const resolveThread = async (threadId: string, resolved: boolean, config: KernelConfig, now: Date = new Date()): Promise<CommentOutcome<WidgetThreadView>> =>
{
    const person = personOf(config);
    const thread = await threadSeen(threadId, config);

    if (person === undefined || thread === undefined)
    {
        return fail("missing");
    }

    const refused = await writeRefusal(thread.sessionId, config);

    if (refused !== undefined)
    {
        return fail("forbidden", refused);
    }

    return single(await config.store.setWidgetThreadResolved(config.tenantId, threadId, resolved ? { by: person.userId, at: now.toISOString() } : undefined), config);
};

/** 스레드를 삭제한다. 첫 댓글을 쓴 사람만 삭제한다 */
export const deleteThread = async (threadId: string, config: KernelConfig): Promise<CommentOutcome<true>> =>
{
    const person = personOf(config);
    const thread = await threadSeen(threadId, config);

    if (person === undefined || thread === undefined)
    {
        return fail("missing");
    }

    if (thread.createdBy !== person.userId)
    {
        return fail("forbidden", "댓글을 처음 쓴 사람만 삭제할 수 있어요.");
    }

    return (await config.store.deleteWidgetThread(config.tenantId, threadId)) ? { ok: true, value: true } : fail("missing");
};
