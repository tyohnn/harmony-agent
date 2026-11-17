import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { backgroundRows } from "./background";
import type { SessionEvent, TimedEvent } from "./events";
import { decodeRecording } from "./recording";

const at = (ms: number, event: SessionEvent): TimedEvent => ({ at: ms, event });

const bash = (toolUseId: string, input: Readonly<Record<string, unknown>>): SessionEvent => ({ kind: "tool.called", toolUseId, name: "Bash", input });

const returned = (toolUseId: string, output: string, isError = false): SessionEvent => ({ kind: "tool.returned", toolUseId, output, isError });

type Listed = Extract<SessionEvent, { kind: "tasks.background" }>["tasks"][number];

const tasks = (...list: ReadonlyArray<Listed>): SessionEvent => ({ kind: "tasks.background", tasks: list });

/** 하위 에이전트가 호출한 셸 명령. 그 에이전트를 호출한 도구 호출의 번호가 `parentToolUseId` 다 */
const subBash = (parent: string, toolUseId: string, input: Readonly<Record<string, unknown>>): SessionEvent => ({ kind: "tool.called", toolUseId, name: "Bash", input, parentToolUseId: parent });

const subReturned = (parent: string, toolUseId: string, output: string, isError = false): SessionEvent => ({ kind: "tool.returned", toolUseId, output, isError, parentToolUseId: parent });

const agent = (toolUseId: string, description: string, extra: Readonly<Record<string, unknown>> = {}): SessionEvent => ({ kind: "tool.called", toolUseId, name: "Task", input: { description, prompt: "…", subagent_type: "general-purpose", ...extra } });

describe("백그라운드 작업 사이드 패널 · 셸 명령", () =>
{
    it("앞에서 실행된 셸 명령도 줄이 되고, 설명이 있으면 설명을, 없으면 명령을 줄의 텍스트로 쓴다", () =>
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

describe("백그라운드 작업 사이드 패널 · 백그라운드 작업과 하위 에이전트", () =>
{
    it("백그라운드로 실행한 셸 명령은 명령 줄이 되지 않고, 작업 목록에 처음 보인 때 시작해 목록에서 빠진 때 끝난다", () =>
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

    it("작업 목록은 받을 때마다 통째로 바뀐다. 다음 목록에 남은 작업은 계속 실행되고 빠진 작업만 끝난다", () =>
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

    it("앞에서 호출한 하위 에이전트(Task · Agent)는 에이전트 줄이 되고 답이 오면 끝난다", () =>
    {
        const rows = backgroundRows([
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Task", input: { description: "Find callers", prompt: "…", subagent_type: "Explore" } }),
            at(200, { kind: "tool.called", toolUseId: "g2", name: "Agent", input: { description: "Write tests", prompt: "…", subagent_type: "general-purpose" } }),
            at(5000, returned("g1", "found 3")),
        ]);

        expect(rows.running).toEqual([{ id: "g2", label: "Write tests", kind: "agent", status: "running", startedAt: 200, subagentType: "general-purpose" }]);
        expect(rows.done).toEqual([{ id: "g1", label: "Find callers", kind: "agent", status: "done", startedAt: 100, endedAt: 5000, subagentType: "Explore" }]);
    });

    it("백그라운드로 호출한 하위 에이전트는 호출에서 줄을 만들지 않고 작업 목록의 줄 하나로만 보이며, 같은 설명으로 실행한 호출의 번호(toolUseId)를 든다", () =>
    {
        const rows = backgroundRows([
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Agent", input: { description: "Review", prompt: "…", run_in_background: true } }),
            at(150, tasks({ id: "a1", type: "local_agent", description: "Review", subagentType: "general-purpose" })),
            at(160, returned("g1", "Async agent launched")),
        ]);

        expect(rows.running).toEqual([{ id: "a1", label: "Review", kind: "agent", status: "running", startedAt: 150, subagentType: "general-purpose", toolUseId: "g1" }]);
        expect(rows.done).toEqual([]);
    });
    it("백그라운드라고 적지 않고 호출한 하위 에이전트도 작업 목록에 오면 줄은 작업 목록의 줄 하나이고 호출한 호출의 번호를 든다. 번호가 없으면 같은 설명의 호출로 잇는다. 지금의 Agent 도구는 적지 않아도 백그라운드로 실행되어 같은 일이 두 줄로 서지 않게 한다", () =>
    {
        const rows = backgroundRows([
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Agent", input: { description: "src/index.js 실행 요약", prompt: "…" } }),
            at(150, tasks({ id: "a1", type: "local_agent", description: "src/index.js 실행 요약", subagentType: "general-purpose" })),
            at(160, returned("g1", "Async agent launched")),
            at(150, subBash("g1", "b1", { command: "node src/index.js", description: "Run once" })),
            at(3000, subReturned("g1", "b1", "사용법")),
            at(4000, tasks()),
        ]);

        expect(rows.running).toEqual([]);
        expect(rows.done).toHaveLength(1);
        expect(rows.done[0]).toMatchObject({ id: "a1", kind: "agent", status: "done", toolUseId: "g1", startedAt: 100, endedAt: 4000 });
        expect(rows.done[0]?.children?.done).toHaveLength(1);
    });

    it("같은 설명으로 호출한 하위 에이전트 둘은 먼저 호출한 호출부터 차례로 작업 목록의 줄과 이어, 줄 둘이 각자 제 호출의 번호를 든다", () =>
    {
        const rows = backgroundRows([
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Agent", input: { description: "읽기", prompt: "…" } }),
            at(110, { kind: "tool.called", toolUseId: "g2", name: "Agent", input: { description: "읽기", prompt: "…" } }),
            at(150, tasks({ id: "a1", type: "local_agent", description: "읽기" }, { id: "a2", type: "local_agent", description: "읽기" })),
        ]);

        expect(rows.running.map((row) => [row.id, row.toolUseId])).toEqual([["a1", "g1"], ["a2", "g2"]]);
    });

    it("작업 목록이 그 하위 에이전트를 호출한 호출보다 먼저 와도 줄은 작업 목록의 줄 하나다. 번호가 없으면 같은 설명으로 잇는다", () =>
    {
        const rows = backgroundRows([
            at(90, tasks({ id: "a1", type: "local_agent", description: "src/index.js 실행 요약" })),
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Agent", input: { description: "src/index.js 실행 요약", prompt: "…" } }),
        ]);

        expect(rows.running).toEqual([expect.objectContaining({ id: "a1", kind: "agent", toolUseId: "g1" })]);
    });

    it("작업 목록이 그 하위 에이전트를 호출한 호출보다 먼저 와도 줄은 작업 목록의 줄 하나다. 번호가 있으면 그 번호로 잇는다", () =>
    {
        const rows = backgroundRows([
            at(90, tasks({ id: "a1", type: "local_agent", description: "src/index.js 실행 요약", toolUseId: "g1" })),
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Agent", input: { description: "src/index.js 실행 요약", prompt: "…" } }),
            at(160, returned("g1", "Async agent launched")),
        ]);

        expect(rows.running).toEqual([expect.objectContaining({ id: "a1", kind: "agent", toolUseId: "g1" })]);
        expect(rows.done).toEqual([]);
    });
});

describe("백그라운드 작업 사이드 패널 · 하위 에이전트의 줄", () =>
{
    it("하위 에이전트가 호출한 셸 명령은 맨 위에 서지 않고 그 에이전트 줄의 children 에 선다. children 이 없는 줄에는 그 칸이 없다", () =>
    {
        const rows = backgroundRows([
            at(100, agent("g1", "Stage 7 App SDK")),
            at(150, bash("t1", { command: "git status" })),
            at(200, subBash("g1", "s1", { command: "npm test", description: "Run tests" })),
            at(300, subReturned("g1", "s1", "ok")),
        ]);

        expect(rows.running).toEqual([
            {
                id: "g1",
                label: "Stage 7 App SDK",
                kind: "agent",
                status: "running",
                startedAt: 100,
                subagentType: "general-purpose",
                children: { running: [], done: [{ id: "s1", label: "Run tests", kind: "command", status: "done", startedAt: 200, endedAt: 300, command: "npm test", output: "ok" }] },
            },
            { id: "t1", label: "git status", kind: "command", status: "running", startedAt: 150, command: "git status" },
        ]);
        expect(rows.done).toEqual([]);
    });

    it("children 도 실행되는 것과 끝난 것으로 나누고, 실행되는 것은 먼저 시작한 것이, 끝난 것은 늦게 끝난 것이 위다. 실패도 그대로 든다", () =>
    {
        const rows = backgroundRows([
            at(100, agent("g1", "Build")),
            at(200, subBash("g1", "s1", { command: "a" })),
            at(210, subBash("g1", "s2", { command: "b" })),
            at(220, subBash("g1", "s3", { command: "c" })),
            at(230, subBash("g1", "s4", { command: "d" })),
            at(400, subReturned("g1", "s3", "boom", true)),
            at(500, subReturned("g1", "s1", "")),
        ]);
        const children = rows.running[0]?.children;

        expect(children?.running.map((row) => row.id)).toEqual(["s2", "s4"]);
        expect(children?.done.map((row) => [row.id, row.status])).toEqual([["s1", "done"], ["s3", "failed"]]);
    });

    it("앞에서 호출한 하위 에이전트가 백그라운드로 실행한 작업은 작업 목록의 parentToolUseId 로 그 에이전트 줄에 붙는다", () =>
    {
        const rows = backgroundRows([
            at(100, agent("g1", "Watch")),
            at(200, subBash("g1", "s1", { command: "tail -f log", description: "Tail log", run_in_background: true })),
            at(250, tasks({ id: "b1", type: "local_bash", description: "Tail log", parentTaskId: "a9", parentToolUseId: "g1" })),
        ]);

        expect(rows.running.map((row) => row.id)).toEqual(["g1"]);
        expect(rows.running[0]?.children).toEqual({
            running: [{ id: "b1", label: "Tail log", kind: "task", status: "running", startedAt: 250, command: "tail -f log" }],
            done: [],
        });
    });

    it("작업 목록에 부모가 없어도, 하위 에이전트가 같은 설명으로 백그라운드에 실행한 셸 명령이면 그 호출의 parentToolUseId 로 붙는다", () =>
    {
        const rows = backgroundRows([
            at(100, agent("g1", "Watch")),
            at(200, subBash("g1", "s1", { command: "sleep 5", description: "Sleep", run_in_background: true })),
            at(250, tasks({ id: "b1", type: "local_bash", description: "Sleep" })),
            at(5250, tasks()),
        ]);

        expect(rows.running.map((row) => row.id)).toEqual(["g1"]);
        expect(rows.running[0]?.children?.done.map((row) => [row.id, row.status, row.endedAt])).toEqual([["b1", "done", 5250]]);
    });

    it("백그라운드 하위 에이전트(local_agent)가 실행한 작업은 parentTaskId 로 그 작업 줄에 붙고, 그 에이전트의 셸 명령은 실행한 호출의 번호로 붙는다", () =>
    {
        const rows = backgroundRows([
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Agent", input: { description: "Review", prompt: "…", run_in_background: true } }),
            at(150, tasks({ id: "a1", type: "local_agent", description: "Review", subagentType: "general-purpose" })),
            at(300, subBash("g1", "s1", { command: "git diff" })),
            at(400, tasks({ id: "a1", type: "local_agent", description: "Review", subagentType: "general-purpose" }, { id: "m1", type: "monitor", description: "Poll CI", parentTaskId: "a1" })),
        ]);

        expect(rows.running.map((row) => row.id)).toEqual(["a1"]);
        expect(rows.running[0]?.children?.running.map((row) => row.id)).toEqual(["s1", "m1"]);
    });

    it("작업 목록이 작업을 실행한 호출의 번호(toolUseId)를 알려 주면 설명이 달라도 그 번호로 잇는다", () =>
    {
        const rows = backgroundRows([
            at(100, { kind: "tool.called", toolUseId: "g1", name: "Agent", input: { description: "Review the diff", prompt: "…", run_in_background: true } }),
            at(150, tasks({ id: "a1", type: "local_agent", description: "Reviewing", toolUseId: "g1" })),
            at(300, subBash("g1", "s1", { command: "git diff" })),
        ]);

        expect(rows.running).toHaveLength(1);
        expect(rows.running[0]).toMatchObject({ id: "a1", toolUseId: "g1" });
        expect(rows.running[0]?.children?.running.map((row) => row.id)).toEqual(["s1"]);
    });

    it("하위 에이전트가 호출한 하위 에이전트는 그 에이전트 줄 아래에 서고, 그 아래의 셸 명령도 따라간다", () =>
    {
        const rows = backgroundRows([
            at(100, agent("g1", "Outer")),
            at(200, { kind: "tool.called", toolUseId: "g2", name: "Task", input: { description: "Inner", prompt: "…" }, parentToolUseId: "g1" }),
            at(300, subBash("g2", "s1", { command: "ls" })),
        ]);

        expect(rows.running.map((row) => row.id)).toEqual(["g1"]);
        expect(rows.running[0]?.children?.running.map((row) => row.id)).toEqual(["g2"]);
        expect(rows.running[0]?.children?.running[0]?.children?.running.map((row) => row.id)).toEqual(["s1"]);
    });

    it("호출한 에이전트의 줄을 찾지 못하면 그 줄은 맨 위에 남는다", () =>
    {
        const rows = backgroundRows([at(200, subBash("gone", "s1", { command: "ls" }))]);

        expect(rows.running.map((row) => row.id)).toEqual(["s1"]);
    });

    it("턴을 멈추면 하위 에이전트 아래의 실행되는 줄도 그때 멈춤으로 끝난다", () =>
    {
        const rows = backgroundRows([
            at(100, agent("g1", "Build")),
            at(200, subBash("g1", "s1", { command: "npm run build" })),
            at(400, { kind: "turn.interrupted" }),
        ]);

        expect(rows.done.map((row) => [row.id, row.status, row.endedAt])).toEqual([["g1", "stopped", 400]]);
        expect(rows.done[0]?.children?.done.map((row) => [row.id, row.status, row.endedAt])).toEqual([["s1", "stopped", 400]]);
    });
});

describe("백그라운드 작업 사이드 패널 · 끝나는 때", () =>
{
    it("답이 끝나도(session.finished) 백그라운드 작업은 계속 실행된다", () =>
    {
        const rows = backgroundRows([
            at(100, tasks({ id: "b1", type: "local_bash", description: "Sleep" })),
            at(200, { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 100, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }),
        ]);

        expect(rows.running.map((row) => row.id)).toEqual(["b1"]);
    });

    it("턴을 멈추면 실행되는 줄이 모두 그때 멈춤으로 끝나고, 끝난 줄은 그대로 둔다", () =>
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

    it("세션이 실패해도 실행되는 줄이 모두 멈춤으로 끝난다", () =>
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

describe("백그라운드 작업 사이드 패널 · 턴", () =>
{
    it("실행되는 줄은 먼저 시작한 것이 위이고, 끝난 줄은 늦게 끝난 것이 위다", () =>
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

describe("백그라운드 작업 사이드 패널 · 실물 녹화(sleep 20 을 백그라운드로 실행하고 그동안 명령 수 세기)", () =>
{
    const root = join(import.meta.dirname, "..", "..", "..");
    const text = readFileSync(join(root, "recordings", "20261105-002634.jsonl"), "utf8");
    const read = decodeRecording(text, { cwd: "/tmp/os-playground/sessions/test", root });
    const events = read.ok ? read.recording.entries.map((entry) => ({ at: entry.at, event: entry.event })) : [];

    it("앞에서 실행된 셸 명령과 20초쯤 실행된 백그라운드 작업이 모두 끝난 줄이 되고, 실행되는 줄은 없다", () =>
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

describe("백그라운드 작업 사이드 패널 · 실물 녹화(하위 에이전트가 파일을 읽고 명령을 한 번 실행)", () =>
{
    const root = join(import.meta.dirname, "..", "..", "..");
    const text = readFileSync(join(root, "recordings", "20261105-015309.jsonl"), "utf8");
    const read = decodeRecording(text, { cwd: "/tmp/os-playground/sessions/test", root });
    const events = read.ok ? read.recording.entries.map((entry) => ({ at: entry.at, event: entry.event })) : [];

    it("맨 위에는 끝난 하위 에이전트 줄 하나만 서고, 그 에이전트가 실행한 명령은 그 줄의 children 에 끝난 줄로 선다", () =>
    {
        expect(read.ok).toBe(true);

        const rows = backgroundRows(events);

        expect(rows.running).toEqual([]);
        expect(rows.done.map((row) => [row.kind, row.label, row.status])).toEqual([["agent", "Read and run src/index.js", "done"]]);
        expect(rows.done[0]?.children?.running).toEqual([]);
        expect(rows.done[0]?.children?.done.map((row) => [row.kind, row.label, row.status, row.command])).toEqual([
            ["command", "Run node src/index.js once and capture exit code", "done", "node src/index.js; echo \"EXIT_CODE=$?\""],
        ]);
        expect(rows.done[0]?.children?.done[0]?.output).toContain("EXIT_CODE=0");
    });
});

