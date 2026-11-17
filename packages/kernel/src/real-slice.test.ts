import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterAll, describe, expect, it } from "vitest";

import { decodeRecording, type SessionEvent } from "@os-playground/session";

import { localConfig } from "./config";
import { runReal, type RealTurn } from "./real";
import type { RunContext } from "./run";
import { SLICE_PARKED, SLICE_RETRY } from "./slice";
import { fakeSdk, type FakeStep } from "./testing/fake-sdk";
import { inlineHost } from "./runner/host";

/**
 * 조각으로 실행되는 실물 턴(`slice.ts`). 마감을 받은 턴이 도구의 경계에서 멈추고, 사람의 답을 부드러운 마감까지만 기다리며, 끝이 아니라
 * `turn.sliced` 로 끝나는지를 가짜 SDK 로 모델 없이 확인한다.
 */
const root = fileURLToPath(new URL("../../..", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "os-playground-slice-"));
const config = localConfig({ PATH: process.env.PATH ?? "", CLAUDE_API_KEY: "키-비밀" }, cwd);

afterAll(() => rmSync(cwd, { recursive: true, force: true }));

const contextOf = (emitted: Array<SessionEvent>, ask: RunContext["ask"] = async () => "allow"): RunContext => ({
    prompt: "안녕",
    cwd,
    signal: new AbortController().signal,
    emit: (event) => emitted.push(event),
    ask,
    askQuestion: async () => undefined,
});

const baseTurn: RealTurn = { attachments: [], excerpts: [], onInterrupt: () => undefined };

const recordedResult = (): SDKMessage =>
{
    const decoded = decodeRecording(readFileSync(join(root, "recordings", "20261105-042952.jsonl"), "utf8"), { cwd, root });
    const raw = decoded.ok ? decoded.recording.entries.find((entry) => entry.event.kind === "session.finished")?.raw : undefined;

    if (typeof raw !== "object" || raw === null || !("type" in raw) || raw.type !== "result")
    {
        throw new Error("녹화에 결과가 없어요.");
    }

    return JSON.parse(JSON.stringify(raw));
};

const result: FakeStep = { kind: "message", message: recordedResult() };
// ⚠ 멈춤 뒤에 SDK 가 내는 결과는 잘 끝난 결과가 아니다(`error_during_execution`). 가짜 SDK 는 멈춤을 따르지 않아 그 결과를 따로 짓는다
const stoppedResult: FakeStep = { kind: "message", message: JSON.parse(JSON.stringify({ ...recordedResult(), subtype: "error_during_execution", is_error: true, errors: [] })) };
const base = { session_id: "sdk-1", transcript_path: "", cwd, permission_mode: "default" };
const pre = (toolUseId: string, toolName = "Bash"): FakeStep => ({ kind: "hook", input: { ...base, hook_event_name: "PreToolUse", tool_name: toolName, tool_input: { command: "ls" }, tool_use_id: toolUseId } });
const never = (): Promise<never> => new Promise(() => undefined);
const later = Date.now() + 60 * 60 * 1000;

describe("조각으로 실행되는 실물 턴", () =>
{
    it("부드러운 마감이 지난 뒤에 새 도구를 열려 하면 다시 호출해 달라고 거절하고 멈추며, 결과 대신 turn.sliced 로 끝난다", async () =>
    {
        const emitted: Array<SessionEvent> = [];
        const fake = fakeSdk([pre("tu1"), stoppedResult]);
        const outcome = await runReal(contextOf(emitted), config, { ...baseTurn, slice: { soft: Date.now() - 1, hard: later } }, inlineHost(fake.sdk));

        expect(fake.hookOutputs[0]?.output).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny", permissionDecisionReason: SLICE_RETRY } });
        expect(fake.interrupted.count).toBe(1);
        expect(outcome).toEqual({ kind: "sliced", reason: "deadline", retry: [{ toolUseId: "tu1", toolName: "Bash" }], cut: [], parked: [] });
        expect(emitted.filter((event) => event.kind === "session.finished" || event.kind === "session.failed")).toEqual([]);
        expect(emitted.at(-1)).toEqual({ kind: "turn.sliced", reason: "deadline", retry: ["tu1"], cut: [], costUsd: expect.any(Number) });
    });

    it("조각을 멈추려고 멈춤을 보낸 뒤에 SDK 가 결과 대신 오류로 던지면 실패가 아니라 끊긴 조각으로 끝난다", async () =>
    {
        const emitted: Array<SessionEvent> = [];
        const fake = fakeSdk([pre("tu1"), { kind: "throw", message: "Claude Code returned an error result: [ede_diagnostic] result_type=user last_content_type=n/a stop_reason=null" }]);
        const outcome = await runReal(contextOf(emitted), config, { ...baseTurn, slice: { soft: Date.now() - 1, hard: later } }, inlineHost(fake.sdk));

        expect(fake.interrupted.count).toBe(1);
        expect(outcome).toMatchObject({ kind: "sliced", reason: "deadline", retry: [{ toolUseId: "tu1", toolName: "Bash" }] });
        expect(emitted.some((event) => event.kind === "session.failed")).toBe(false);
        expect(emitted.at(-1)).toMatchObject({ kind: "turn.sliced", retry: ["tu1"] });
    });

    it("멈춤을 보내지 않았는데 SDK 가 오류로 던지면 마감이 있어도 실패다", async () =>
    {
        const emitted: Array<SessionEvent> = [];
        const outcome = await runReal(contextOf(emitted), config, { ...baseTurn, slice: { soft: later, hard: later } }, inlineHost(fakeSdk([{ kind: "throw", message: "모델에 닿지 못했어요" }]).sdk));

        expect(outcome).toEqual({ kind: "finished" });
        expect(emitted.at(-1)).toMatchObject({ kind: "session.failed", message: expect.stringContaining("모델에 닿지 못했어요") });
    });

    it("멈추기로 한 뒤에 잘 끝난 결과가 오면 멈춤보다 먼저 끝난 턴이라 끊긴 조각이 아니라 끝으로 낸다", async () =>
    {
        const emitted: Array<SessionEvent> = [];
        const outcome = await runReal(contextOf(emitted), config, { ...baseTurn, slice: { soft: Date.now() - 1, hard: later } }, inlineHost(fakeSdk([pre("tu1"), result]).sdk));

        expect(outcome).toEqual({ kind: "finished" });
        expect(emitted.some((event) => event.kind === "session.finished")).toBe(true);
        expect(emitted.some((event) => event.kind === "turn.sliced")).toBe(false);
    });

    it("마감 전에 끝난 턴은 마감이 있어도 그대로 끝난다", async () =>
    {
        const emitted: Array<SessionEvent> = [];
        const fake = fakeSdk([pre("tu1"), result]);
        const outcome = await runReal(contextOf(emitted), config, { ...baseTurn, slice: { soft: later, hard: later } }, inlineHost(fake.sdk));

        expect(outcome).toEqual({ kind: "finished" });
        expect(fake.interrupted.count).toBe(0);
        expect(emitted.some((event) => event.kind === "session.finished")).toBe(true);
        expect(emitted.some((event) => event.kind === "turn.sliced")).toBe(false);
    });

    it("사람의 답을 부드러운 마감까지 받지 못하면 그 호출을 거절로 풀고 질문을 맡겨 두고 멈춘다", async () =>
    {
        const emitted: Array<SessionEvent> = [];
        const forgotten: Array<string> = [];
        const fake = fakeSdk([pre("tu1"), { kind: "permission", toolName: "Bash", toolUseId: "tu1", input: { command: "rm -rf build" } }, stoppedResult]);
        const outcome = await runReal({ ...contextOf(emitted, never), forget: (requestId) => forgotten.push(requestId) }, config, { ...baseTurn, slice: { soft: Date.now() + 50, hard: later } }, inlineHost(fake.sdk));
        const asked = emitted.find((event) => event.kind === "permission.asked");

        expect(fake.permissions).toEqual([expect.objectContaining({ behavior: "deny", message: SLICE_PARKED })]);
        expect(outcome).toEqual({
            kind: "sliced",
            reason: "approval",
            retry: [],
            cut: [],
            parked: [{ requestId: asked?.kind === "permission.asked" ? asked.requestId : "", toolUseId: "tu1", toolName: "Bash", input: { command: "rm -rf build" } }],
        });
        expect(emitted.some((event) => event.kind === "permission.answered")).toBe(false);
        expect(forgotten).toEqual([asked?.kind === "permission.asked" ? asked.requestId : "없음"]);
        expect(emitted.at(-1)).toMatchObject({ kind: "turn.sliced", reason: "approval" });
    });

    it("앞 조각에서 사람이 허락한 호출은 같은 도구 · 같은 넣은 값일 때 한 번만 묻지 않고 통과한다", async () =>
    {
        const asked: Array<string> = [];
        const emitted: Array<SessionEvent> = [];
        const fake = fakeSdk([
            { kind: "permission", toolName: "Bash", toolUseId: "tu1", input: { command: "rm -rf build" } },
            { kind: "permission", toolName: "Bash", toolUseId: "tu2", input: { command: "rm -rf build" } },
            result,
        ]);
        const approved = { toolName: "Bash", input: { command: "rm -rf build" } };

        await runReal(contextOf(emitted, async (requestId) =>
        {
            asked.push(requestId);

            return "deny";
        }), config, { ...baseTurn, slice: { soft: later, hard: later, approved } }, inlineHost(fake.sdk));

        expect(fake.permissions.map((answer) => answer.behavior)).toEqual(["allow", "deny"]);
        expect(asked).toHaveLength(1);
        expect(emitted.filter((event) => event.kind === "permission.answered").map((event) => (event.kind === "permission.answered" ? event.decision : ""))).toEqual(["allow", "deny"]);
    });
});
