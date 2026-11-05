import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { backgroundRows } from "./background";
import type { SessionEvent, TimedEvent } from "./events";
import { decodeRecording } from "./recording";

const at = (ms: number, event: SessionEvent): TimedEvent => ({ at: ms, event });

const bash = (toolUseId: string, input: Readonly<Record<string, unknown>>): SessionEvent => ({ kind: "tool.called", toolUseId, name: "Bash", input });

const returned = (toolUseId: string, output: string, isError = false): SessionEvent => ({ kind: "tool.returned", toolUseId, output, isError });

const tasks = (...list: ReadonlyArray<{ id: string; type: string; description: string; subagentType?: string }>): SessionEvent => ({ kind: "tasks.background", tasks: list });

describe("백그라운드 작업 곁칸 · 셸 명령", () =>
{
    it("앞에서 돈 셸 명령도 줄이 되고, 설명이 있으면 설명을, 없으면 명령을 줄의 글로 쓴다", () =>
    {
        const rows = backgroundRows([
            at(100, bash("t1", { command: "npm test", description: "Run all checks" })),
            at(200, bash("t2", { command: "ls -la" })),
        ]);

        expect(rows.running).toEqual([
            { id: "t1", label: "Run all checks", kind: "command", status: "running", startedAt: 100, command: "npm test" },
            { id: "t2", label: "ls -la", kind: "command", status: "running", startedAt: 200, command: "ls -la" },
        ]);
        expect(rows.done).toEqual([]);
    });

    it("셸 명령은 답이 오면 끝나고 출력을 함께 든다. 오류로 답하면 실패다", () =>
    {
        const rows = backgroundRows([
            at(100, bash("t1", { command: "npm test", description: "Run all checks" })),
            at(150, bash("t2", { command: "false", description: "Fail on purpose" })),
            at(900, returned("t1", "all green")),
            at(950, returned("t2", "exit 1", true)),
        ]);

        expect(rows.running).toEqual([]);
        expect(rows.done).toEqual([
            { id: "t2", label: "Fail on purpose", kind: "command", status: "failed", startedAt: 150, endedAt: 950, command: "false", output: "exit 1" },
            { id: "t1", label: "Run all checks", kind: "command", status: "done", startedAt: 100, endedAt: 900, command: "npm test", output: "all green" },
        ]);
    });

    it("끝난 셸 명령의 출력은 4000자까지만 든다", () =>
    {
        const rows = backgroundRows([
            at(0, bash("t1", { command: "yes | head -n 9000" })),
            at(10, returned("t1", "y".repeat(9000))),
        ]);

        expect(rows.done[0]?.output?.length).toBe(4000);
    });

    it("셸이 아닌 도구 호출은 줄이 되지 않는다", () =>
    {
        const rows = backgroundRows([
            at(0, { kind: "tool.called", toolUseId: "r1", name: "Read", input: { file_path: "/w/a" } }),
            at(10, returned("r1", "a")),
        ]);

        expect(rows).toEqual({ running: [], done: [] });
    });
});

describe("백그라운드 작업 곁칸 · 백그라운드 작업과 하위 에이전트", () =>
{
    it("백그라운드로 띄운 셸 명령은 명령 줄이 되지 않고, 작업 목록에 처음 보인 때 시작해 목록에서 빠진 때 끝난다", () =>
    {
        const launched = [
            at(100, bash("t1", { command: "sleep 20", description: "Sleep 20 seconds", run_in_background: true })),
            at(300, tasks({ id: "b1", type: "local_bash", description: "Sleep 20 seconds" })),
            at(310, returned("t1", "Command running in background with ID: b1")),
        ];

        expect(backgroundRows(launched)).toEqual({
            running: [{ id: "b1", label: "Sleep 20 seconds", kind: "task", status: "running", startedAt: 300, command: "sleep 20" }],
            done: [],
        });
        expect(backgroundRows([...launched, at(20300, tasks())])).toEqual({
            running: [],
            done: [{ id: "b1", label: "Sleep 20 seconds", kind: "task", status: "done", startedAt: 300, endedAt: 20300, command: "sleep 20" }],
        });
    });

    it("작업 목록은 받을 때마다 통째로 바뀐다. 다음 목록에 남은 작업은 계속 돌고 빠진 작업만 끝난다", () =>
    {
        const rows = backgroundRows([
            at(100, tasks({ id: "b1", type: "local_bash", description: "Watch logs" })),
            at(200, tasks({ id: "b1", type: "local_bash", description: "Watch logs" }, { id: "b2", type: "monitor", description: "Poll CI" })),
            at(500, tasks({ id: "b2", type: "monitor", description: "Poll CI" })),
        ]);

        expect(rows.running).toEqual([{ id: "b2", label: "Poll CI", kind: "task", status: "running", startedAt: 200 }]);
        expect(rows.done).toEqual([{ id: "b1", label: "Watch logs", kind: "task", status: "done", startedAt: 100, endedAt: 500 }]);
    });

    it("백그라운드 작업 중 local_agent 는 하위 에이전트 줄이고 에이전트의 종류를 함께 든다", () =>
    {
        const rows = backgroundRows([
            at(100, tasks({ id: "a1", type: "local_agent", description: "Review the diff", subagentType: "general-purpose" })),
        ]);

        expect(rows.running).toEqual([{ id: "a1", label: "Review the diff", kind: "agent", status: "running", startedAt: 100, subagentType: "general-purpose" }]);
    });

    it("앞에서 부른 하위 에이전트(Task · Agent)는 에이전트 줄이 되고 답이 오면 끝난다", () =>
    {
        const rows = backgroundRows([
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Task", input: { description: "Find callers", prompt: "…", subagent_type: "Explore" } }),
            at(200, { kind: "tool.called", toolUseId: "g2", name: "Agent", input: { description: "Write tests", prompt: "…", subagent_type: "general-purpose" } }),
            at(5000, returned("g1", "found 3")),
        ]);

        expect(rows.running).toEqual([{ id: "g2", label: "Write tests", kind: "agent", status: "running", startedAt: 200, subagentType: "general-purpose" }]);
        expect(rows.done).toEqual([{ id: "g1", label: "Find callers", kind: "agent", status: "done", startedAt: 100, endedAt: 5000, subagentType: "Explore" }]);
    });

    it("백그라운드로 부른 하위 에이전트는 호출에서 줄을 만들지 않고 작업 목록의 줄 하나로만 보인다", () =>
    {
        const rows = backgroundRows([
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Agent", input: { description: "Review", prompt: "…", run_in_background: true } }),
            at(150, tasks({ id: "a1", type: "local_agent", description: "Review", subagentType: "general-purpose" })),
            at(160, returned("g1", "Async agent launched")),
        ]);

        expect(rows.running).toEqual([{ id: "a1", label: "Review", kind: "agent", status: "running", startedAt: 150, subagentType: "general-purpose" }]);
        expect(rows.done).toEqual([]);
    });
});

describe("백그라운드 작업 곁칸 · 끝나는 때", () =>
{
    it("답이 끝나도(session.finished) 백그라운드 작업은 계속 돈다", () =>
    {
        const rows = backgroundRows([
            at(100, tasks({ id: "b1", type: "local_bash", description: "Sleep" })),
            at(200, { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 100, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }),
        ]);

        expect(rows.running.map((row) => row.id)).toEqual(["b1"]);
    });

    it("차례를 멈추면 도는 줄이 모두 그때 멈춤으로 끝나고, 끝난 줄은 그대로 둔다", () =>
    {
        const rows = backgroundRows([
            at(100, bash("t1", { command: "npm test" })),
            at(150, returned("t1", "ok")),
            at(200, bash("t2", { command: "npm run build" })),
            at(300, tasks({ id: "b1", type: "local_bash", description: "Sleep" })),
            at(400, { kind: "turn.interrupted" }),
        ]);

        expect(rows.running).toEqual([]);
        expect(rows.done.map((row) => [row.id, row.status, row.endedAt])).toEqual([["b1", "stopped", 400], ["t2", "stopped", 400], ["t1", "done", 150]]);
    });

    it("세션이 실패해도 도는 줄이 모두 멈춤으로 끝난다", () =>
    {
        const rows = backgroundRows([
            at(100, bash("t1", { command: "npm test" })),
            at(700, { kind: "session.failed", message: "SDK 가 결과 없이 끝났어요." }),
        ]);

        expect(rows.done).toEqual([{ id: "t1", label: "npm test", kind: "command", status: "stopped", startedAt: 100, endedAt: 700, command: "npm test" }]);
    });

    it("멈춘 뒤에 늦게 온 답은 멈춘 줄을 바꾸지 않는다", () =>
    {
        const rows = backgroundRows([
            at(100, bash("t1", { command: "npm test" })),
            at(200, { kind: "turn.interrupted" }),
            at(250, returned("t1", "interrupted", true)),
        ]);

        expect(rows.done.map((row) => [row.status, row.endedAt])).toEqual([["stopped", 200]]);
    });
});

describe("백그라운드 작업 곁칸 · 차례", () =>
{
    it("도는 줄은 먼저 시작한 것이 위이고, 끝난 줄은 늦게 끝난 것이 위다", () =>
    {
        const rows = backgroundRows([
            at(100, bash("t1", { command: "a" })),
            at(200, bash("t2", { command: "b" })),
            at(300, bash("t3", { command: "c" })),
            at(400, bash("t4", { command: "d" })),
            at(500, returned("t3", "")),
            at(600, returned("t1", "")),
        ]);

        expect(rows.running.map((row) => row.id)).toEqual(["t2", "t4"]);
        expect(rows.done.map((row) => row.id)).toEqual(["t1", "t3"]);
    });
});

describe("백그라운드 작업 곁칸 · 실물 녹취(sleep 20 을 백그라운드로 띄우고 그동안 명령 수 세기)", () =>
{
    const root = join(import.meta.dirname, "..", "..", "..");
    const text = readFileSync(join(root, "recordings", "20261105-002634.jsonl"), "utf8");
    const read = decodeRecording(text, { cwd: "/tmp/os-playground/sessions/test", root });
    const events = read.ok ? read.recording.entries.map((entry) => ({ at: entry.at, event: entry.event })) : [];

    it("앞에서 돈 셸 명령과 20초쯤 돈 백그라운드 작업이 모두 끝난 줄이 되고, 도는 줄은 없다", () =>
    {
        expect(read.ok).toBe(true);

        const rows = backgroundRows(events);
        const shown = rows.done.find((row) => row.label === "Show index.js contents and line count");
        const slept = rows.done.find((row) => row.label === "Sleep 20 seconds in background");

        expect(rows.running).toEqual([]);
        expect(shown).toMatchObject({ kind: "command", status: "done", command: "cat -A src/index.js | head -50; echo ---; wc -l src/index.js" });
        expect(shown?.output).toContain("33 src/index.js");
        expect(slept).toMatchObject({ kind: "task", status: "done", command: "sleep 20" });
        expect((slept?.endedAt ?? 0) - (slept?.startedAt ?? 0)).toBeGreaterThan(15000);
        expect((slept?.endedAt ?? 0) - (slept?.startedAt ?? 0)).toBeLessThan(30000);
        expect(rows.done.map((row) => row.label)).toEqual(["Sleep 20 seconds in background", "Show index.js contents and line count"]);
    });
});
