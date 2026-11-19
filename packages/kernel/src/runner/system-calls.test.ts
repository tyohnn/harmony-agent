import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { SDKControlGetContextUsageResponse, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterAll, describe, expect, it } from "vitest";

import { decodeRecording, type SessionEvent } from "@os-playground/session";

import { localConfig } from "../config";
import { runReal, type RealTurn } from "../real";
import type { RunContext } from "../run";
import { fakeSdk, type FakeStep } from "../testing/fake-sdk";
import { inlineHost } from "./host";

/**
 * 서버가 `os` 창구의 DB 에 알리는 시스템 도구의 호출(`system-tools/remote.ts`). 훅 · 승인의 질문을 받았을 때 무엇을 적고 붙들고 삭제하는지,
 * 그 쓰기가 끝난 뒤에 답을 보내는지를 가짜 SDK 로 모델 없이 잰다.
 */
const root = fileURLToPath(new URL("../../../..", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "os-playground-system-calls-"));
const config = localConfig({ PATH: process.env.PATH ?? "", CLAUDE_API_KEY: "키-비밀" }, cwd);

afterAll(() => rmSync(cwd, { recursive: true, force: true }));

const contextOf = (emitted: Array<SessionEvent>): RunContext => ({
    prompt: "안녕",
    cwd,
    signal: new AbortController().signal,
    emit: (event) => emitted.push(event),
    ask: async () => "always",
    askQuestion: async () => undefined,
});

const baseTurn: RealTurn = { attachments: [], excerpts: [], onInterrupt: () => undefined };

/** 녹화에서 꺼낸 SDK 의 결과 메시지 */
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

const result = recordedResult();

const usage: SDKControlGetContextUsageResponse = JSON.parse("{\"categories\":[],\"totalTokens\":10,\"maxTokens\":100,\"rawMaxTokens\":100,\"percentage\":10,\"gridRows\":[],\"model\":\"m\",\"memoryFiles\":[],\"mcpTools\":[],\"agents\":[],\"isAutoCompactEnabled\":false,\"apiUsage\":null}");

describe("서버가 창구에 알리는 시스템 도구의 호출", () =>
{
    const base = { session_id: "sdk-1", transcript_path: "", cwd, permission_mode: "default" };
    const pre = (toolUseId: string, toolName = "mcp__os__drive_write"): FakeStep => ({ kind: "hook", input: { ...base, hook_event_name: "PreToolUse", tool_name: toolName, tool_input: { path: toolUseId }, tool_use_id: toolUseId } });

    it("PreToolUse 훅을 받으면 그 호출을 적고, 끝난 호출과 사람이 거절한 호출은 삭제한다", async () =>
    {
        const log: Array<string> = [];
        const steps: ReadonlyArray<FakeStep> = [
            pre("tu1"),
            { kind: "hook", input: { ...base, hook_event_name: "PostToolUse", tool_name: "mcp__os__drive_write", tool_input: { path: "tu1" }, tool_response: {}, tool_use_id: "tu1" } },
            pre("tu2"),
            { kind: "permission", toolName: "mcp__os__drive_write", toolUseId: "tu2", input: { path: "tu2" } },
            { kind: "message", message: result },
        ];
        const system = {
            servers: {},
            allowedTools: [],
            expect: async (toolUseId: string, toolName: string, input: unknown) =>
            {
                log.push(`expect ${toolUseId} ${toolName} ${JSON.stringify(input)}`);
            },
            hold: async (toolUseId: string) =>
            {
                log.push(`hold ${toolUseId}`);
            },
            clear: async (toolUseId: string) =>
            {
                log.push(`clear ${toolUseId}`);
            },
            settle: async (toolUseId: string) =>
            {
                log.push(`settle ${toolUseId}`);
            },
        };

        await runReal({ ...contextOf([]), ask: async () => "deny" }, config, { ...baseTurn, system }, inlineHost(fakeSdk(steps, usage).sdk));

        expect(log).toEqual(["expect tu1 mcp__os__drive_write {\"path\":\"tu1\"}", "settle tu1", "expect tu2 mcp__os__drive_write {\"path\":\"tu2\"}", "hold tu2", "settle tu2"]);

        log.length = 0;
        await runReal({ ...contextOf([]), ask: async () => "allow" }, config, { ...baseTurn, system }, inlineHost(fakeSdk(steps.slice(2), usage).sdk));

        expect(log).toEqual(["expect tu2 mcp__os__drive_write {\"path\":\"tu2\"}", "hold tu2", "clear tu2"]);
    });

    it("늘 묻기로 답한 호출은 처음부터 붙든 채로 적는다. 적고 나서 붙드는 사이의 틈이 없다", async () =>
    {
        const log: Array<string> = [];
        const definition = { appendSystemPrompt: "", autoMemory: false as const, allowedTools: [], disallowedTools: [], alwaysAsk: ["mcp__os__drive_write"], hooks: {}, mcpServers: {} };
        const system = {
            servers: {},
            allowedTools: [],
            expect: async (toolUseId: string, _toolName: string, _input: unknown, held: boolean) =>
            {
                log.push(`expect ${toolUseId} ${held ? "붙듦" : "풀림"}`);
            },
            hold: async (toolUseId: string) =>
            {
                log.push(`hold ${toolUseId}`);
            },
        };

        await runReal(contextOf([]), config, { ...baseTurn, definition, system }, inlineHost(fakeSdk([pre("tu1"), pre("tu2", "Read"), { kind: "message", message: result }], usage).sdk));

        expect(log).toEqual(["expect tu1 붙듦", "expect tu2 풀림"]);
    });

    it("「승인 요청」 방식이면 묻지 않는 목록에 없는 쓰기 도구는 훅이 빈 답이어도 붙든 채로 적고, 사람이 허락해야 푼다(Vercel 보안 리뷰 #21 · #22)", async () =>
    {
        const log: Array<string> = [];
        const system = {
            servers: {},
            allowedTools: ["mcp__os__drive_list"],
            expect: async (toolUseId: string, _toolName: string, _input: unknown, held: boolean) =>
            {
                log.push(`expect ${toolUseId} ${held ? "붙듦" : "풀림"}`);
            },
            hold: async (toolUseId: string) =>
            {
                log.push(`hold ${toolUseId}`);
            },
            clear: async (toolUseId: string) =>
            {
                log.push(`clear ${toolUseId}`);
            },
            settle: async (toolUseId: string) =>
            {
                log.push(`settle ${toolUseId}`);
            },
        };
        const steps: ReadonlyArray<FakeStep> = [
            pre("tu1"),
            { kind: "permission", toolName: "mcp__os__drive_write", toolUseId: "tu1", input: { path: "tu1" } },
            pre("tu2", "mcp__os__drive_list"),
            pre("tu3", "Bash"),
            { kind: "message", message: result },
        ];

        await runReal({ ...contextOf([]), ask: async () => "allow" }, config, { ...baseTurn, options: { mode: "default" }, system }, inlineHost(fakeSdk(steps, usage).sdk));

        expect(log).toEqual(["expect tu1 붙듦", "hold tu1", "clear tu1", "expect tu2 풀림", "expect tu3 풀림"]);
    });

    it("「자동」 · 「모든 권한 허용」 방식은 SDK 가 사람에게 묻지 않고 정하므로 훅이 빈 답인 쓰기 도구를 붙들지 않는다", async () =>
    {
        for (const mode of ["auto", "bypassPermissions"])
        {
            const log: Array<string> = [];
            const system = {
                servers: {},
                allowedTools: [],
                expect: async (toolUseId: string, _toolName: string, _input: unknown, held: boolean) =>
                {
                    log.push(`expect ${toolUseId} ${held ? "붙듦" : "풀림"}`);
                },
            };

            await runReal(contextOf([]), config, { ...baseTurn, options: { mode }, system }, inlineHost(fakeSdk([pre("tu1"), { kind: "message", message: result }], usage).sdk));

            expect(log).toEqual(["expect tu1 풀림"]);
        }
    });

    it("붙들기를 DB 에 적지 못하면 사람이 허락해도 승인을 거절로 답하고 그 호출을 삭제한다", async () =>
    {
        const log: Array<string> = [];
        const fake = fakeSdk([pre("tu1"), { kind: "permission", toolName: "mcp__os__drive_write", toolUseId: "tu1", input: { path: "tu1" } }, { kind: "message", message: result }], usage);
        const system = {
            servers: {},
            allowedTools: [],
            hold: async () =>
            {
                throw new Error("DB 에 닿지 못했어요");
            },
            settle: async (toolUseId: string) =>
            {
                log.push(`settle ${toolUseId}`);
            },
        };

        await runReal({ ...contextOf([]), ask: async () => "allow" }, config, { ...baseTurn, system }, inlineHost(fake.sdk));

        expect(fake.permissions).toEqual([expect.objectContaining({ behavior: "deny" })]);
        expect(log).toEqual(["settle tu1"]);
    });

    it("훅의 답과 승인의 답은 창구의 DB 에 쓰기가 끝난 뒤에 보낸다. 클로드 코드는 답을 받고 곧바로 창구를 호출한다", async () =>
    {
        const fake = fakeSdk([pre("tu1"), { kind: "permission", toolName: "mcp__os__drive_write", toolUseId: "tu1", input: { path: "tu1" } }, { kind: "message", message: result }], usage);
        const seen: Array<string> = [];
        const slowly = async (what: string): Promise<void> =>
        {
            await new Promise((resolve) => setTimeout(resolve, 20));
            seen.push(`${what} 훅 답 ${fake.hookOutputs.length} · 승인 답 ${fake.permissions.length}`);
        };
        const system = { servers: {}, allowedTools: [], expect: async () => slowly("적기"), hold: async () => slowly("붙들기"), clear: async () => slowly("풀기"), settle: async () => slowly("삭제하기") };

        await runReal({ ...contextOf([]), ask: async () => "allow" }, config, { ...baseTurn, system }, inlineHost(fake.sdk));

        expect(seen).toEqual(["적기 훅 답 0 · 승인 답 0", "붙들기 훅 답 1 · 승인 답 0", "풀기 훅 답 1 · 승인 답 0"]);
        expect(fake.permissions).toHaveLength(1);
    });

    it("도구를 쓰기 전의 판정이 실패하면 허용하지 않고 사람에게 묻는다", async () =>
    {
        const fake = fakeSdk([pre("tu1"), { kind: "message", message: result }], usage);
        const apps = {
            servers: {},
            allowedTools: [],
            context: [],
            prepareInput: async () =>
            {
                throw new Error("DB 를 읽지 못했어요");
            },
            afterTool: async () => undefined,
        };

        await runReal(contextOf([]), config, { ...baseTurn, apps }, inlineHost(fake.sdk));

        expect(fake.hookOutputs.find((each) => each.name === "PreToolUse")?.output).toMatchObject({ hookSpecificOutput: { permissionDecision: "ask" } });
    });
});
