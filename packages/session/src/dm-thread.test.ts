import { describe, expect, it } from "vitest";

import { THREAD_DONE_TOOL, threadDone } from "./dm-thread";
import type { SessionEvent } from "./events";

/**
 * DM 스레드가 끝났는지(2026-11-08). 끝남은 DB 의 표가 아니라 그 스레드의 이벤트에서 읽는다
 * (`docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 */
const said = (text: string): SessionEvent => ({ kind: "user.said", text });
const done = (id: string): ReadonlyArray<SessionEvent> => [
    { kind: "tool.called", toolUseId: id, name: THREAD_DONE_TOOL, input: { result: "표지를 고쳤어요" } },
    { kind: "tool.returned", toolUseId: id, output: "{\"ok\":true}", isError: false },
];

describe("DM 스레드의 끝남", () =>
{
    it("마지막 사용자 메시지 뒤에 thread.done 이 성공했으면 스레드는 끝났다. 그 뒤에 사람이 말하면 다시 열린다", () =>
    {
        const finished = [said("표지 고쳐 줘"), ...done("t1")];

        expect(threadDone(finished)).toBe(true);
        expect(threadDone([...finished, said("하나 더")])).toBe(false);
        expect(threadDone([...finished, said("하나 더"), ...done("t2")])).toBe(true);
    });

    it("thread.done 이 실패했거나 아직 돌아오지 않았으면 끝나지 않았다", () =>
    {
        expect(threadDone([said("표지 고쳐 줘"), { kind: "tool.called", toolUseId: "t1", name: THREAD_DONE_TOOL, input: {} }])).toBe(false);
        expect(threadDone([said("표지 고쳐 줘"), { kind: "tool.called", toolUseId: "t1", name: THREAD_DONE_TOOL, input: {} }, { kind: "tool.returned", toolUseId: "t1", output: "거절", isError: true }])).toBe(false);
    });

    it("사람이 「완료하기」를 누르면 끝났고, 그 뒤에 말하면 다시 열린다", () =>
    {
        const completed: ReadonlyArray<SessionEvent> = [said("표지 고쳐 줘"), { kind: "thread.completed", at: "2026-11-08T09:00:00.000Z", by: "김지수" }];

        expect(threadDone(completed)).toBe(true);
        expect(threadDone([...completed, said("다시 볼게")])).toBe(false);
    });

    it("하위 에이전트가 호출한 thread.done 은 세지 않는다", () =>
    {
        expect(threadDone([said("표지 고쳐 줘"), { kind: "tool.called", toolUseId: "t1", name: THREAD_DONE_TOOL, input: {}, parentToolUseId: "a1" }, { kind: "tool.returned", toolUseId: "t1", output: "{}", isError: false, parentToolUseId: "a1" }])).toBe(false);
    });
});
