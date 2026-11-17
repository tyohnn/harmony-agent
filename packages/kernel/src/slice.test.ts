import { afterEach, describe, expect, it, vi } from "vitest";

import { carryNote, sliceWatch } from "./slice";

/**
 * 조각의 감시(`slice.ts`). 시각은 갈음해 넘긴다.
 */
afterEach(() =>
{
    vi.useRealTimers();
});

const call = (toolUseId: string, toolName = "Bash") => ({ toolUseId, toolName });

describe("조각의 감시", () =>
{
    it("부드러운 마감 전에는 도구를 열고, 마감 뒤에 도구 하나가 끝나면 그 경계에서 멈추라고 한다", () =>
    {
        let now = 0;
        const stops: Array<string> = [];
        const watch = sliceWatch({ soft: 100, hard: 10_000 }, () => stops.push("멈춤"), () => now);

        expect(watch.hook("PreToolUse", call("tu1"))).toEqual({ stop: false });
        now = 150;
        expect(watch.hook("PostToolUse", call("tu1"))).toEqual({ stop: true });
        expect(stops).toEqual([]);
        watch.stop();
        watch.stop();
        expect(stops).toEqual(["멈춤"]);
        expect(watch.outcome()).toEqual({ kind: "sliced", reason: "deadline", retry: [], cut: [], parked: [] });
        watch.dispose();
    });

    it("마감 뒤에 새 도구를 열려 해도 실행되고 있는 호출이 있으면 멈추지 않고, 그 호출이 끝난 경계에서 멈추라고 한다", () =>
    {
        let now = 0;
        const watch = sliceWatch({ soft: 100, hard: 10_000 }, () => undefined, () => now);

        watch.hook("PreToolUse", call("tu1"));
        now = 150;
        expect(watch.hook("PreToolUse", call("tu2"))).toMatchObject({ stop: false, output: { hookSpecificOutput: { permissionDecision: "deny" } } });
        expect(watch.hook("PostToolUse", call("tu1"))).toEqual({ stop: true });
        watch.dispose();
    });

    it("딱딱한 마감에 닿으면 경계를 기다리지 않고 멈추고, 실행되던 호출은 끝났는지 모르는 호출로 넘긴다", () =>
    {
        vi.useFakeTimers();

        const stops: Array<string> = [];
        const watch = sliceWatch({ soft: Date.now() + 100, hard: Date.now() + 1000 }, () => stops.push("멈춤"));

        watch.hook("PreToolUse", call("tu1", "mcp__노트__검색"));
        vi.advanceTimersByTime(999);
        expect(stops).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(stops).toEqual(["멈춤"]);
        expect(watch.outcome()).toEqual({ kind: "sliced", reason: "deadline", retry: [], cut: [call("tu1", "mcp__노트__검색")], parked: [] });
        watch.dispose();
    });

    it("마감 전에 답이 온 질문은 그 답이고, 앞 조각의 허락은 칸의 차례가 달라도 같은 넣은 값의 호출 한 번에만 쓰인다", async () =>
    {
        const watch = sliceWatch({ soft: Date.now() + 60_000, hard: Date.now() + 60_000, approved: { toolName: "Bash", input: { timeout: 1, command: "ls" } } }, () => undefined);

        expect(await watch.wait(Promise.resolve("allow"), { ...call("tu1"), requestId: "r1", input: {} })).toBe("allow");
        expect(watch.takeApproved("Bash", { command: "pwd", timeout: 1 })).toBe(false);
        expect(watch.takeApproved("Bash", { command: "ls", timeout: 1 })).toBe(true);
        expect(watch.takeApproved("Bash", { command: "ls", timeout: 1 })).toBe(false);
        expect(watch.outcome()).toEqual({ kind: "finished" });
        watch.dispose();
    });
});

describe("이어 가기 텍스트", () =>
{
    it("다시 보낼 호출과 끝났는지 모르는 호출을 나눠 알리고, 맡겨 둔 질문의 답을 알린다", () =>
    {
        const parked = { ...call("tu3"), requestId: "r1", input: {} };
        const note = carryNote({ kind: "sliced", reason: "approval", retry: [call("tu1")], cut: [call("tu2", "Read")], parked: [parked] }, new Map([["r1", "allow"]]));

        expect(note).toContain("Bash 호출을 허락했어요");
        expect(note).toContain("열지 않은 호출: Bash(tu1)");
        expect(note).toContain("실행되던 중에 끊긴 호출: Read(tu2)");
        expect(carryNote({ kind: "sliced", reason: "approval", retry: [], cut: [], parked: [parked] }, new Map([["r1", "deny"]]))).toContain("허락하지 않았어요");
        expect(carryNote({ kind: "sliced", reason: "approval", retry: [], cut: [], parked: [parked] })).toContain("허락하지 않았어요");
    });
});
