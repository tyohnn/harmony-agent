import { describe, expect, it } from "vitest";

import type { SessionEvent } from "@os-playground/session";

import { channelSessionName, compactedSince, coordinatorThreads, noteEnding, pendingNotes, replyThreadOf, turnReply, wakesNow } from "./channel-session";

/**
 * 코디네이터의 채널 세션(10c-5). 채널마다 하나이고 끊지 않는다. 코디네이터에게 가는 말이 모두 이 세션으로 오고, 답은 그 말이 온 스레드에
 * 선다. 스레드의 턴이 끝나면 알림이 곧바로 이 세션에 닿는다. 쉬고 있으면 그 알림으로 실행하고, 실행되고 있으면 그 턴이 끝난 뒤 쌓인 알림을
 * 한 차례로 넘긴다.
 *
 * 마케팅팀 채널: 팀장(코디네이터) · 카피 · 리서처. 민지가 본문에 멘션 없이 남긴 말(m1)과 카피가 팀장에게 전한 말(m2 의 스레드).
 */
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const finished = (result: string, isError = false): SessionEvent => ({ kind: "session.finished", subtype: isError ? "error_during_execution" : "success", isError, costUsd: 0.001, durationMs: 1, turns: 1, usage, result });
const fromMinji = { threadId: "m1", person: { userId: "u1", name: "민지" } };
const fromCopy = { via: "coordinator.send", from: { instanceId: "d-copy", name: "카피" }, sessionId: "s-copy", threadId: "m2", origin: "s-copy#0", hops: 1 } as const;
const note = (id: string, title: string): SessionEvent => ({ kind: "channel.noted", id, at: "2026-11-05T05:00:00.000Z", threadId: "m3", title, agent: "리서처", line: `- 14:00 [${title}](/teams/t1?thread=m3) · 리서처`, reply: "끝냈어요" });
const briefed: SessionEvent = { kind: "channel.briefed", mode: "channel", text: "<channel-briefing>…</channel-briefing>", tokens: 100, cut: [] };

describe("채널 세션의 이름", () =>
{
    it("채널 이름과 그 채널의 역할 이름이다. 팀 채널은 팀장, 프로젝트 채널은 코디네이터이고 날짜를 넣지 않는다", () =>
    {
        expect([channelSessionName("마케팅", "team"), channelSessionName("가을 캠페인", "project")]).toEqual(["마케팅 · 팀 코디네이터", "가을 캠페인 · 코디네이터"]);
    });
});

describe("답이 설 스레드", () =>
{
    it("사람이 채널에 남긴 말이면 그 말이 선 스레드(본문에 남긴 말이면 그 메시지가 뿌리인 스레드)다", () =>
    {
        expect(replyThreadOf({ inbound: fromMinji })).toBe("m1");
    });

    it("스레드의 에이전트가 coordinator.send 로 보낸 메시지이면 보낸 스레드다", () =>
    {
        expect(replyThreadOf({ relay: fromCopy })).toBe("m2");
    });

    it("알림으로 실행한 턴이나 출처가 없는 말은 답이 어느 스레드에도 서지 않는다", () =>
    {
        expect(replyThreadOf({})).toBeUndefined();
        expect(replyThreadOf(undefined)).toBeUndefined();
        expect(replyThreadOf({ relay: { ...fromCopy, via: "thread.send" } })).toBeUndefined();
    });
});

describe("스레드가 끝났다는 알림", () =>
{
    it("아직 브리핑에 실리지 않은 알림은 마지막 브리핑 뒤에 쌓인 것이다. 실행되는 턴의 브리핑 앞에 온 알림은 그 턴이 받는다", () =>
    {
        const said: SessionEvent = { kind: "user.said", text: "정리해 줘", inbound: fromMinji };

        expect(pendingNotes([note("n1", "시장 조사")]).map((each) => each.id)).toEqual(["n1"]);
        expect(pendingNotes([note("n1", "시장 조사"), said, briefed, note("n2", "근거")]).map((each) => each.id)).toEqual(["n2"]);
        expect(pendingNotes([said, note("n1", "시장 조사"), briefed])).toEqual([]);
    });

    it("채널 세션이 쉬고 있으면 알림으로 곧바로 실행한다", () =>
    {
        expect(wakesNow({ running: false, queued: 0, pending: 1 })).toBe(true);
    });

    it("실행되고 있으면 실행하지 않고, 그 턴이 끝난 뒤 대기열이 비었으면 쌓인 알림을 한 차례로 넘긴다. 쌓인 알림이 없으면 실행하지 않는다", () =>
    {
        expect(wakesNow({ running: true, queued: 0, pending: 2 })).toBe(false);
        expect(wakesNow({ running: false, queued: 0, pending: 2 })).toBe(true);
        expect(wakesNow({ running: false, queued: 0, pending: 0 })).toBe(false);
    });

    it("대기열에 다음 메시지가 있으면 그 턴의 브리핑이 알림을 함께 받으므로 따로 실행하지 않는다", () =>
    {
        expect(wakesNow({ running: false, queued: 1, pending: 2 })).toBe(false);
    });

    it("알림에는 그 턴의 답을 싣고 길면 뒷부분을 줄인다. 그 턴에 쓴 글이 없으면 SDK 의 결과를 싣는다. 실패로 끝났으면 답 대신 실패의 이유를 싣는다", () =>
    {
        const ending = noteEnding([{ kind: "user.said", text: "조사해 줘" }, finished("가".repeat(1_000))]);
        const long = ending !== undefined && "reply" in ending ? ending.reply : "";

        expect(noteEnding([{ kind: "user.said", text: "조사해 줘" }, finished("근거 셋을 찾았어요")])).toEqual({ reply: "근거 셋을 찾았어요" });
        expect(long.endsWith("…(뒷부분 줄임)")).toBe(true);
        expect(long.length).toBeLessThan(400);
        expect(noteEnding([{ kind: "user.said", text: "조사해 줘" }, { kind: "session.failed", message: "이 말의 녹화가 없어요." }])).toEqual({ error: "이 말의 녹화가 없어요." });
        expect(noteEnding([{ kind: "user.said", text: "조사해 줘" }, finished("턴 상한에 닿았어요", true)])).toEqual({ error: "턴 상한에 닿았어요" });
    });

    it("에이전트가 한 턴에 답을 여러 메시지로 나눠 썼으면 알림에는 그 턴에 쓴 글을 모두 차례대로 싣는다. 하위 에이전트의 글은 싣지 않는다", () =>
    {
        const ending = noteEnding([
            { kind: "user.said", text: "세 줄로 정리해 줘" },
            { kind: "assistant.text", messageId: "a1", index: 0, text: "1. 20대 캠핑 인구가 늘었다" },
            { kind: "assistant.text", messageId: "s1", index: 0, text: "하위 에이전트의 메모", parentToolUseId: "t1" },
            { kind: "assistant.text", messageId: "a2", index: 0, text: "2. 장비는 대여를 선호한다" },
            { kind: "assistant.text", messageId: "a3", index: 0, text: "답은 위 세 줄이고 웹은 쓰지 않았어요" },
            finished("답은 위 세 줄이고 웹은 쓰지 않았어요"),
        ]);

        expect(ending).toEqual({ reply: "1. 20대 캠핑 인구가 늘었다\n\n2. 장비는 대여를 선호한다\n\n답은 위 세 줄이고 웹은 쓰지 않았어요" });
    });

    it("턴의 답은 그 턴에 쓴 글을 모두 잇고, 같은 메시지 조각이 다시 오면 마지막 것을 쓰며, 쓴 글이 없으면 SDK 의 결과다", () =>
    {
        expect(turnReply([
            { kind: "assistant.text", messageId: "a1", index: 0, text: "초안" },
            { kind: "assistant.text", messageId: "a2", index: 0, text: "둘째" },
            { kind: "assistant.text", messageId: "a1", index: 0, text: "첫째" },
        ], "둘째")).toBe("첫째\n\n둘째");
        expect(turnReply([{ kind: "user.said", text: "해 줘" }], " 결과 ")).toBe("결과");
    });

    it("답도 실패도 없이 끝난 턴(멈춤)은 알리지 않는다", () =>
    {
        expect(noteEnding([{ kind: "user.said", text: "조사해 줘" }, { kind: "turn.interrupted" }])).toBeUndefined();
        expect(noteEnding([{ kind: "user.said", text: "조사해 줘" }, finished("  ")])).toBeUndefined();
    });
});

describe("압축 뒤 첫 턴", () =>
{
    it("마지막 브리핑 뒤에 SDK 가 대화를 압축했으면(PreCompact · PostCompact 훅이나 compact_boundary) 압축 뒤 첫 턴이다", () =>
    {
        expect(compactedSince([briefed, { kind: "hook", name: "PostCompact", input: {} }])).toBe(true);
        expect(compactedSince([briefed, { kind: "hook", name: "PreCompact", input: {} }])).toBe(true);
        expect(compactedSince([briefed, { kind: "sdk.other", type: "system", subtype: "compact_boundary" }])).toBe(true);
    });

    it("압축이 그 앞 브리핑보다 먼저였거나 압축이 없으면 아니다", () =>
    {
        expect(compactedSince([{ kind: "hook", name: "PostCompact", input: {} }, briefed])).toBe(false);
        expect(compactedSince([briefed, { kind: "hook", name: "Stop", input: {} }])).toBe(false);
    });
});

describe("스레드에 서는 코디네이터의 말", () =>
{
    const timeline = (events: ReadonlyArray<SessionEvent>) => ({ startedAt: Date.parse("2026-11-05T05:00:00.000Z"), events: events.map((event, index) => ({ at: index * 1_000, event })) });

    it("사람이 남긴 말과 그 턴의 마지막 답이 그 스레드에 코디네이터의 메시지로 선다. 전한 말은 전한 이의 말로 선다", () =>
    {
        const threads = coordinatorThreads(timeline([
            { kind: "user.said", text: "이번 주 할 일을 정리해 줘", inbound: fromMinji },
            briefed,
            finished("세 가지예요."),
            { kind: "user.said", text: "근거를 받아 주세요", relay: fromCopy },
            finished("리서처에게 맡겼어요."),
        ]), "팀장");

        expect(threads.get("m1")).toEqual({
            status: "finished",
            since: "2026-11-05T05:00:00.000Z",
            lines: [
                { at: "2026-11-05T05:00:00.000Z", role: "human", who: "민지", text: "이번 주 할 일을 정리해 줘" },
                { at: "2026-11-05T05:00:02.000Z", role: "coordinator", who: "팀장", text: "세 가지예요." },
            ],
        });
        expect(threads.get("m2")?.lines.map((line) => [line.role, line.who])).toEqual([["relay", "카피"], ["coordinator", "팀장"]]);
    });

    it("알림으로 실행한 턴의 답은 어느 스레드에도 서지 않는다", () =>
    {
        const threads = coordinatorThreads(timeline([note("n1", "시장 조사"), { kind: "user.said", text: "끝난 스레드를 확인해 줘" }, finished("요약을 고쳤어요.")]), "팀장");

        expect([...threads.keys()]).toEqual([]);
    });

    it("그 스레드의 말로 실행되는 턴은 답하는 중, 대기열에 선 말은 기다리는 중이고, 실패로 끝났으면 실패다", () =>
    {
        const running = coordinatorThreads(timeline([{ kind: "user.said", text: "정리해 줘", inbound: fromMinji }, { kind: "user.queued", queueId: "q1", text: "근거를 받아 주세요", relay: fromCopy }]), "팀장");
        const failed = coordinatorThreads(timeline([{ kind: "user.said", text: "정리해 줘", inbound: fromMinji }, { kind: "session.failed", message: "멈췄어요" }]), "팀장");

        expect(running.get("m1")?.status).toBe("running");
        expect(running.get("m2")).toEqual({ status: "queued", since: "2026-11-05T05:00:01.000Z", lines: [] });
        expect(failed.get("m1")?.status).toBe("failed");
    });
});
