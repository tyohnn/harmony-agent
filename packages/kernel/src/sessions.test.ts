import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { encodeLine, type RecordingEntry, type SessionEvent } from "@os-playground/session";

import { readConfig, type KernelConfig } from "./config";
import { answer, forgetSessions, listSessions, sendMessage, startSession, subscribe } from "./sessions";

/**
 * 장부를 녹취 재생으로 끝까지 잰다. 임시 폴더에 저장소의 모양(turbo.json · 본보기 · 녹취)을 세우고 그 위에서 돈다.
 */
let root = "";
let config: KernelConfig;
const previous = process.env.KERNEL_WORKSPACES;

const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const finished = (turns: number): SessionEvent => ({ kind: "session.finished", subtype: "success", isError: false, costUsd: 0.01, durationMs: 10, turns, usage });
const entry = (event: SessionEvent): RecordingEntry => ({ kind: "event", at: 0, event });

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-sessions-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));

    const places = { cwd: "/recorded/cwd", root: "/recorded/root" };
    const lines = [
        encodeLine({ kind: "header", version: 1, prompt: "고쳐 줘", model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0.0.0" }, places),
        ...[
            entry({ kind: "user.said", text: "고쳐 줘" }),
            entry({ kind: "tool.called", toolUseId: "t1", name: "Edit", input: { file_path: "/recorded/cwd/README.md" } }),
            entry({ kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Edit", input: {} }),
            entry({ kind: "permission.answered", requestId: "p1", decision: "allow" }),
            entry({ kind: "tool.returned", toolUseId: "t1", output: "ok", isError: false }),
            entry(finished(2)),
            entry({ kind: "user.said", text: "커밋해 줘" }),
            entry({ kind: "assistant.text", messageId: "m2", index: 0, text: "커밋했어요" }),
            entry(finished(1)),
        ].map((line) => encodeLine(line, places)),
    ];

    writeFileSync(join(root, "recordings", "20261104-000000.jsonl"), `${lines.join("\n")}\n`);
    config = readConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    if (previous === undefined)
    {
        delete process.env.KERNEL_WORKSPACES;
    }
    else
    {
        process.env.KERNEL_WORKSPACES = previous;
    }
});

const watch = (id: string): { readonly events: Array<SessionEvent>; readonly until: (match: (event: SessionEvent) => boolean, count?: number) => Promise<void> } =>
{
    const events: Array<SessionEvent> = [];

    subscribe(id, 0, (timed) => events.push(timed.event), config);

    return {
        events,
        until: async (match, count = 1) =>
        {
            for (let tries = 0; tries < 200; tries += 1)
            {
                if (events.filter(match).length >= count)
                {
                    return;
                }

                await new Promise((resolve) => setTimeout(resolve, 10));
            }

            throw new Error(`기다린 사건이 오지 않았다. 받은 것: ${events.map((event) => event.kind).join(", ")}`);
        },
    };
};

const requestOf = (events: ReadonlyArray<SessionEvent>): string =>
{
    const asked = events.find((event) => event.kind === "permission.asked");

    return asked !== undefined && asked.kind === "permission.asked" ? asked.requestId : "";
};

describe("세션 장부 · 녹취 재생", () =>
{
    it("첫 차례를 녹취대로 내고 승인을 기다렸다가, 답하면 그 차례를 마친다", async () =>
    {
        const { id } = startSession("고쳐 줘", config);
        const run = watch(id);

        await run.until((event) => event.kind === "permission.asked");
        expect(run.events.some((event) => event.kind === "session.finished")).toBe(false);

        expect(answer(id, requestOf(run.events), "allow")).toBe(true);
        await run.until((event) => event.kind === "session.finished");
        expect(run.events.map((event) => event.kind)).toEqual(["user.said", "tool.called", "permission.asked", "permission.answered", "tool.returned", "session.finished"]);
    });

    it("녹취의 경로는 이 세션의 작업 폴더로 되돌아온다", async () =>
    {
        const { id } = startSession("고쳐 줘", config);
        const run = watch(id);

        await run.until((event) => event.kind === "tool.called");

        const called = run.events.find((event) => event.kind === "tool.called");

        expect(called?.kind === "tool.called" && called.input).toEqual({ file_path: join(root, "workspaces", id, "README.md") });
    });

    it("승인을 기다리는 동안에는 이어 말할 수 없다", async () =>
    {
        const { id } = startSession("고쳐 줘", config);
        const run = watch(id);

        await run.until((event) => event.kind === "permission.asked");
        expect(sendMessage(id, "커밋해 줘", config)).toBe("busy");
    });

    it("끝난 세션에 녹취의 다음 말로 이어 말하면 그 차례를 낸다", async () =>
    {
        const { id } = startSession("고쳐 줘", config);
        const run = watch(id);

        await run.until((event) => event.kind === "permission.asked");
        answer(id, requestOf(run.events), "allow");
        await run.until((event) => event.kind === "session.finished");

        expect(sendMessage(id, "커밋해 줘", config)).toBe("sent");
        await run.until((event) => event.kind === "session.finished", 2);
        expect(run.events.filter((event) => event.kind === "assistant.text")).toEqual([{ kind: "assistant.text", messageId: "m2", index: 0, text: "커밋했어요" }]);
    });

    it("녹취와 다른 말로 이어 말하면 그 차례만 실패하고, 녹취의 말이 무엇인지 알린다", async () =>
    {
        const { id } = startSession("고쳐 줘", config);
        const run = watch(id);

        await run.until((event) => event.kind === "permission.asked");
        answer(id, requestOf(run.events), "allow");
        await run.until((event) => event.kind === "session.finished");

        sendMessage(id, "다른 말", config);
        await run.until((event) => event.kind === "session.failed");
        expect(run.events.at(-1)).toEqual({ kind: "session.failed", message: "녹취와 다른 말이에요. 녹취의 이번 차례는 「커밋해 줘」예요." });
    });

    it("서버가 다시 떠도 세션 기록에서 목록과 지난 사건이 돌아오고, 이어 말할 수 있다", async () =>
    {
        const { id } = startSession("고쳐 줘", config);
        const before = watch(id);

        await before.until((event) => event.kind === "permission.asked");
        answer(id, requestOf(before.events), "allow");
        await before.until((event) => event.kind === "session.finished");

        forgetSessions();

        expect(listSessions(config).map((summary) => summary.id)).toContain(id);

        const after = watch(id);

        expect(after.events).toEqual(before.events);
        expect(sendMessage(id, "커밋해 줘", config)).toBe("sent");
        await after.until((event) => event.kind === "session.finished", 2);
    });

    it("없는 세션에는 이어 말할 수 없다", () =>
    {
        expect(sendMessage("00000000-0000-0000-0000-000000000000", "안녕", config)).toBe("missing");
    });
});
