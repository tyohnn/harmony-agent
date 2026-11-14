import { describe, expect, it } from "vitest";

import type { Decision, Recording, SessionEvent } from "@os-playground/session";

import { runReplay } from "./replay";
import type { RunContext } from "./run";

const recording: Recording = {
    header: { kind: "header", version: 1, prompt: "README 고쳐 줘", model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0.3.318" },
    entries: [
        { kind: "event", at: 0, event: { kind: "user.said", text: "README 고쳐 줘" } },
        { kind: "event", at: 10, event: { kind: "tool.called", toolUseId: "t1", name: "Edit", input: {} }, raw: { type: "assistant" } },
        { kind: "event", at: 20, event: { kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Edit", input: {} } },
        { kind: "event", at: 30, event: { kind: "permission.answered", requestId: "p1", decision: "allow" } },
        { kind: "event", at: 40, event: { kind: "tool.returned", toolUseId: "t1", output: "ok", isError: false } },
    ],
};

const collect = (decision: Decision): { readonly context: RunContext; readonly events: Array<SessionEvent>; readonly raws: Array<unknown>; readonly asked: Array<string> } =>
{
    const events: Array<SessionEvent> = [];
    const raws: Array<unknown> = [];
    const asked: Array<string> = [];

    return {
        events,
        raws,
        asked,
        context: {
            prompt: "README 고쳐 줘",
            cwd: "/w",
            emit: (event, raw) =>
            {
                events.push(event);
                raws.push(raw);
            },
            ask: async (requestId) =>
            {
                asked.push(requestId);

                return decision;
            },
            askQuestion: async () => undefined,
            signal: new AbortController().signal,
        },
    };
};

describe("녹취 재생", () =>
{
    it("사람의 첫 메시지는 다시 내지 않는다. 세션을 여는 쪽이 이미 냈다", async () =>
    {
        const run = collect("allow");

        await runReplay(run.context, recording.entries, 0);

        expect(run.events.filter((event) => event.kind === "user.said")).toEqual([]);
    });

    it("승인은 녹취의 답을 쓰지 않고 지금 사람에게 물어 그 답을 낸다", async () =>
    {
        const run = collect("deny");

        await runReplay(run.context, recording.entries, 0);

        expect(run.asked).toEqual(["p1"]);
        expect(run.events.filter((event) => event.kind === "permission.answered")).toEqual([{ kind: "permission.answered", requestId: "p1", decision: "deny" }]);
    });

    it("나머지 이벤트는 녹취의 턴 그대로 내고 원래의 SDK 메시지도 함께 넘긴다", async () =>
    {
        const run = collect("allow");

        await runReplay(run.context, recording.entries, 0);

        expect(run.events.map((event) => event.kind)).toEqual(["tool.called", "permission.asked", "permission.answered", "tool.returned"]);
        expect(run.raws[0]).toEqual({ type: "assistant" });
    });

    it("도구를 실행하지 않는 것이 기본이고, 갈고리를 주면 녹취의 결과를 내기 직전에 그 호출로 호출한다. 지금 거부한 호출과 녹취에서 실패한 호출은 호출하지 않는다", async () =>
    {
        const failed: ReadonlyArray<Recording["entries"][number]> = [
            { kind: "event", at: 50, event: { kind: "tool.called", toolUseId: "t2", name: "mcp__os__inbox_report", input: { title: "실패" } } },
            { kind: "event", at: 60, event: { kind: "tool.returned", toolUseId: "t2", output: "실패했어요", isError: true } },
        ];
        const entries = [...recording.entries, ...failed];
        const allowed = collect("allow");
        const hooked: Array<string> = [];

        await runReplay(allowed.context, entries, 0, async (call) =>
        {
            hooked.push(`${call.toolUseId}:${allowed.events.length}`);
        });

        const denied = collect("deny");
        const none: Array<string> = [];

        await runReplay(denied.context, entries, 0, async (call) =>
        {
            none.push(call.toolUseId);
        });

        expect(hooked).toEqual(["t1:3"]);
        expect(allowed.events[3]).toMatchObject({ kind: "tool.returned", toolUseId: "t1" });
        expect(none).toEqual([]);
    });

    it("객관식 질문도 녹취의 답을 쓰지 않고 지금 사람에게 물어 그 답을 낸다. 답하지 않으면 건너뛴 것으로 낸다", async () =>
    {
        const questions = [{ question: "어느 쪽으로 갈까요?", options: [{ label: "가" }, { label: "나" }] }];
        const entries: ReadonlyArray<Recording["entries"][number]> = [
            { kind: "event", at: 0, event: { kind: "question.asked", requestId: "q1", toolUseId: "t9", questions } },
            { kind: "event", at: 10, event: { kind: "question.answered", requestId: "q1", answers: { "어느 쪽으로 갈까요?": "가" } } },
        ];
        const run = collect("allow");

        await runReplay({ ...run.context, askQuestion: async () => ({ "어느 쪽으로 갈까요?": "나" }) }, entries, 0);

        expect(run.events).toEqual([entries[0]?.event, { kind: "question.answered", requestId: "q1", answers: { "어느 쪽으로 갈까요?": "나" } }]);

        const skipped = collect("allow");

        await runReplay(skipped.context, entries, 0);

        expect(skipped.events.at(-1)).toEqual({ kind: "question.answered", requestId: "q1", answers: {}, skipped: true });
    });

    it("멈추라는 신호가 오면 남은 이벤트를 내지 않는다", async () =>
    {
        const run = collect("allow");
        const abort = new AbortController();

        abort.abort();
        await runReplay({ ...run.context, signal: abort.signal }, recording.entries, 0);

        expect(run.events).toEqual([]);
    });
});
