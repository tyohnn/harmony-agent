import { randomUUID } from "node:crypto";

import { COMMENT_MAX, commentCall, mentionsAgent, type WidgetThreadView } from "@os-playground/apps";
import { fold, type SessionEvent } from "@os-playground/session";

import { getApp } from "./apps";
import { type KernelConfig } from "./config";
import { loadSession } from "./registry";
import { sendMessage, type SendResult } from "./turns";

/**
 * 댓글로 에이전트 멘션하기(2026-11-09, 2b, `docs/decisions/2026-11-09-앱-화면의-댓글은-세션을-보는-사람이-함께-보는-스레드다.md`).
 *
 * ⚠ **멘션할 수 있는 것은 그 대화의 에이전트(세션의 배포된 에이전트) 하나다.** 댓글에 그 배포된 에이전트의 이름을 `@이름` 으로 적었을 때만 멘션한다(`mentionsAgent`).
 * ⚠ **멘션한 댓글은 그 세션에 사람의 메시지로 들어간다.** 글은 멘션한 댓글이고 발췌에 화면 · 고정점 · 앞의 댓글을 싣는다(`commentCall`). 보낸 이는 호출한 사람이라
 *    그 턴의 승인도 그 사람이 한다. 말에는 스레드의 출처(`comment.threadId`)를 싣는다. 실행되는 턴이 있으면 대기열에 선다.
 * ⚠ **그 턴이 끝나면 마지막 답이 스레드에 에이전트의 댓글로 선다**(`recordCommentTurn`, `turns.ts` 의 턴 끝). 실패하거나 멈춘 턴은 답을 달지 않는다.
 *    답은 댓글의 상한(2,000자)에서 자른다. 쓴 이는 그 배포된 에이전트, 호출한 사람은 `viaPerson` 이다.
 * ⚠ 누가 호출할 수 있는지는 댓글을 쓸 수 있는지와 같다. 호출하기 전에 `widget-comments.ts` 가 보기와 쓰기(채널의 구성원)를 판정한다.
 */
export const callFromComment = async (thread: WidgetThreadView, config: KernelConfig): Promise<SendResult | "not-called"> =>
{
    const record = await config.store.getSession(config.tenantId, thread.sessionId);
    const instance = record?.instanceId === undefined ? undefined : await config.store.getAgentInstance(config.tenantId, record.instanceId);
    const last = thread.comments.at(-1);

    if (instance === undefined || last === undefined || last.authorKind !== "person" || !mentionsAgent(last.body, instance.name))
    {
        return "not-called";
    }

    const [app, session] = await Promise.all([getApp(thread.appId, config), loadSession(thread.sessionId, config)]);
    const call = commentCall(thread, app?.name);
    const options = session === undefined ? undefined : fold(session.events.map((timed) => timed.event)).lastOptions;

    return sendMessage(thread.sessionId, { text: call.text, excerpts: call.excerpts, comment: { threadId: thread.id }, ...(options === undefined ? {} : { options }) }, config);
};

/** 턴의 마지막 답. 끝난 턴의 결과가 먼저이고, 없으면 그 턴의 글을 잇는다 */
const answerOf = (turn: ReadonlyArray<SessionEvent>): string | undefined =>
{
    const finished = turn.find((event): event is Extract<SessionEvent, { kind: "session.finished" }> => event.kind === "session.finished");

    if (finished === undefined || finished.isError)
    {
        return undefined;
    }

    const texts = new Map<string, string>();

    for (const event of turn)
    {
        if (event.kind === "assistant.text")
        {
            texts.set(`${event.messageId}:${event.index}`, event.text);
        }
    }

    const answer = (finished.result ?? [...texts.values()].at(-1) ?? "").trim();

    return answer === "" ? undefined : answer;
};

const clip = (text: string): string => (text.length <= COMMENT_MAX ? text : `${text.slice(0, COMMENT_MAX - 1)}…`);

/**
 * 끝난 턴이 댓글에서 호출한 말로 시작했으면 마지막 답을 그 스레드에 에이전트의 댓글로 단다. 단 답이 있으면 `true` 다.
 *
 * ⚠ 스레드가 그사이 삭제됐으면 달지 않는다(DB 가 없는 스레드에는 적지 않는다).
 */
export const recordCommentTurn = async (sessionId: string, turn: ReadonlyArray<SessionEvent>, instanceId: string | undefined, config: KernelConfig, now: Date = new Date()): Promise<boolean> =>
{
    const said = turn.find((event): event is Extract<SessionEvent, { kind: "user.said" }> => event.kind === "user.said");
    const answer = answerOf(turn);

    if (said?.comment === undefined || answer === undefined || instanceId === undefined)
    {
        return false;
    }

    const thread = await config.store.getWidgetThread(config.tenantId, said.comment.threadId);

    if (thread === undefined || thread.sessionId !== sessionId)
    {
        return false;
    }

    const added = await config.store.addWidgetComment(config.tenantId, {
        id: randomUUID(),
        threadId: thread.id,
        authorKind: "agent",
        authorId: instanceId,
        ...(said.by === undefined ? {} : { viaPerson: said.by.userId }),
        body: clip(answer),
        now: now.toISOString(),
    });

    return added !== undefined;
};
