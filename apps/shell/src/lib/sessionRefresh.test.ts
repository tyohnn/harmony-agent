import { describe, expect, it } from "vitest";

import type { SessionEvent } from "@os-playground/session";

import { serverDrawnSignal } from "./sessionRefresh";

/**
 * 세션 화면이 서버가 그린 값(메모리 · 스레드 목록)을 다시 읽을 때(2026-11-12). 대화의 이벤트마다 읽지 않고, 값이 바뀔 수 있는 이벤트만 센다.
 */
const said: SessionEvent = { kind: "user.said", text: "안녕" };
const finished: SessionEvent = { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const called = (toolUseId: string, name: string, parentToolUseId?: string): SessionEvent => ({ kind: "tool.called", toolUseId, name, input: {}, ...(parentToolUseId === undefined ? {} : { parentToolUseId }) });
const returned = (toolUseId: string): SessionEvent => ({ kind: "tool.returned", toolUseId, output: "{}", isError: false });

describe("서버가 그린 값을 다시 읽을 때", () =>
{
    it("말 · 텍스트 · 보통 도구 호출은 세지 않는다", () =>
    {
        expect(serverDrawnSignal([said, { kind: "assistant.text", text: "네", messageId: "m-1", index: 0 }, called("t-1", "Read"), returned("t-1")])).toBe(0);
    });

    it("턴이 끝나거나 실패하거나 멈추면 센다", () =>
    {
        expect(serverDrawnSignal([said, finished, said, { kind: "session.failed", message: "x" }, { kind: "turn.interrupted" }])).toBe(3);
    });

    it("기억을 적은 이벤트와 스레드를 끝낸 이벤트를 센다", () =>
    {
        expect(serverDrawnSignal([{ kind: "memory.written", paths: ["a.md"] }, { kind: "thread.completed", at: "2026-11-12T09:00:00.000Z", by: "김지수" }])).toBe(2);
    });

    it("스레드를 여는 · 보내는 · 끝내는 도구는 돌아온 때 센다. 돌아오기 전과 하위 에이전트가 호출한 것은 세지 않는다", () =>
    {
        expect(serverDrawnSignal([called("t-1", "mcp__os__thread_open")])).toBe(0);
        expect(serverDrawnSignal([called("t-1", "mcp__os__thread_open"), returned("t-1"), called("t-2", "mcp__os__thread_send"), returned("t-2"), called("t-3", "mcp__os__thread_done"), returned("t-3")])).toBe(3);
        expect(serverDrawnSignal([called("t-4", "mcp__os__thread_open", "t-0"), returned("t-4")])).toBe(0);
    });
});
