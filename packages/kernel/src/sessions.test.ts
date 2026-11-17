import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { encodeLine, type RecordingEntry, type SessionEvent } from "@os-playground/session";

import { localConfig, type KernelConfig } from "./config";
import { live } from "./registry";
import { answer, deleteSession, flushSession, forgetSessions, interruptSession, listSessions, renameSession, sendMessage, sendNow, setSessionFlags, startSession, stopTask, subscribe, unqueue } from "./sessions";

/**
 * DB 를 녹화 재생으로 끝까지 확인한다. 임시 폴더에 저장소의 모양(turbo.json · 본보기 · 녹화)을 세우고 그 위에서 실행된다.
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
    config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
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

const watch = async (id: string): Promise<{ readonly events: Array<SessionEvent>; readonly until: (match: (event: SessionEvent) => boolean, count?: number) => Promise<void> }> =>
{
    const events: Array<SessionEvent> = [];

    await subscribe(id, 0, (timed) => events.push(timed.event), config);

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

            throw new Error(`기다린 이벤트가 오지 않았다. 받은 것: ${events.map((event) => event.kind).join(", ")}`);
        },
    };
};

/** 턴이 끝나 다음 메시지를 바로 받을 때까지 기다린다. `session.finished` 뒤에도 메모리 맞추기 · 일지 쓰기가 끝나야 턴이 비워진다 */
const idle = async (id: string): Promise<void> =>
{
    for (let tries = 0; tries < 200 && live().get(id)?.turn !== undefined; tries += 1)
    {
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
};

const requestOf = (events: ReadonlyArray<SessionEvent>): string =>
{
    const asked = events.find((event) => event.kind === "permission.asked");

    return asked !== undefined && asked.kind === "permission.asked" ? asked.requestId : "";
};

describe("세션 DB · 녹화 재생", () =>
{
    it("첫 턴을 녹화대로 내고 승인을 기다렸다가, 답하면 그 턴을 마친다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");
        expect(run.events.some((event) => event.kind === "session.finished")).toBe(false);

        expect(await answer(id, requestOf(run.events), "allow", config)).toBe("answered");
        await run.until((event) => event.kind === "session.finished");
        expect(run.events.map((event) => event.kind)).toEqual(["user.said", "tool.called", "permission.asked", "permission.answered", "tool.returned", "session.finished"]);
    });

    it("녹화의 경로는 이 세션의 작업 폴더로 되돌아온다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "tool.called");

        const called = run.events.find((event) => event.kind === "tool.called");

        expect(called?.kind === "tool.called" && called.input).toEqual({ file_path: join(root, "workspaces", id, "README.md") });
    });

    it("승인을 기다리는 동안 보낸 메시지는 대기열에 섰다가, 그 턴이 끝나면 다음 턴으로 나간다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");
        expect(await sendMessage(id, { text: "커밋해 줘" }, config)).toBe("queued");
        expect(run.events.at(-1)).toMatchObject({ kind: "user.queued", text: "커밋해 줘" });

        await answer(id, requestOf(run.events), "allow", config);
        await run.until((event) => event.kind === "session.finished", 2);

        const said = run.events.filter((event) => event.kind === "user.said");

        expect(said.map((event) => event.kind === "user.said" && event.text)).toEqual(["고쳐 줘", "커밋해 줘"]);
        const queued = run.events.find((event) => event.kind === "user.queued");

        expect(said[1]?.kind === "user.said" ? said[1].queueId : undefined).toBe(queued?.kind === "user.queued" ? queued.queueId : "없음");
    });

    it("멈추면 기다리던 승인을 거두고 「멈춤」을 내며, 그 뒤에도 이어 말할 수 있다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");
        expect(await interruptSession(id, config)).toBe(true);
        await run.until((event) => event.kind === "turn.interrupted");

        expect(run.events.some((event) => event.kind === "permission.answered")).toBe(false);
        expect(await interruptSession(id, config)).toBe(false);
        expect(await sendMessage(id, { text: "커밋해 줘" }, config)).toBe("sent");
    });

    it("대기열의 말을 「지금 보내기」 하면 실행되는 턴을 멈추고 그 말을 바로 보낸다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");
        await sendMessage(id, { text: "커밋해 줘" }, config);

        const queued = run.events.at(-1);

        expect(queued?.kind === "user.queued" && await sendNow(id, queued.queueId, config)).toBe(true);
        await run.until((event) => event.kind === "user.said", 2);
        expect(run.events.map((event) => event.kind)).toContain("turn.interrupted");
    });

    it("대기열에서 뺀 말은 나가지 않는다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");
        await sendMessage(id, { text: "커밋해 줘" }, config);

        const queued = run.events.at(-1);

        expect(queued?.kind === "user.queued" && await unqueue(id, queued.queueId, config)).toBe(true);
        await answer(id, requestOf(run.events), "allow", config);
        await run.until((event) => event.kind === "session.finished");
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(run.events.filter((event) => event.kind === "user.said")).toHaveLength(1);
        expect(run.events.map((event) => event.kind)).toContain("user.unqueued");
    });

    it("끝난 세션에 녹화의 다음 메시지로 이어 말하면 그 턴을 낸다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");
        await answer(id, requestOf(run.events), "allow", config);
        await run.until((event) => event.kind === "session.finished");
        await idle(id);

        expect(await sendMessage(id, { text: "커밋해 줘" }, config)).toBe("sent");
        await run.until((event) => event.kind === "session.finished", 2);
        expect(run.events.filter((event) => event.kind === "assistant.text")).toEqual([{ kind: "assistant.text", messageId: "m2", index: 0, text: "커밋했어요" }]);
    });

    it("녹화와 다른 말로 이어 말하면 그 턴만 실패하고, 녹화의 말이 무엇인지 알린다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");
        await answer(id, requestOf(run.events), "allow", config);
        await run.until((event) => event.kind === "session.finished");

        await sendMessage(id, { text: "다른 말" }, config);
        await run.until((event) => event.kind === "session.failed");
        expect(run.events.at(-1)).toEqual({ kind: "session.failed", message: "녹화와 다른 말이에요. 녹화에 있는 말은 「커밋해 줘」예요." });
    });

    it("옛 이벤트 녹화의 재생은 커널 시험(KERNEL_EVENT_REPLAY=on)에서만 실행된다. 꺼져 있으면 첫 메시지에 맞는 테이프가 없는 턴을 멈추고 npm run record 로 테이프를 녹화하라고 알린다", async () =>
    {
        vi.stubEnv("KERNEL_EVENT_REPLAY", "off");

        try
        {
            const { id } = await startSession({ text: "고쳐 줘" }, config);
            const run = await watch(id);

            await run.until((event) => event.kind === "session.failed");
            expect(run.events.at(-1)).toEqual({ kind: "session.failed", message: "이 말의 테이프가 없어요. 시나리오를 만들고 npm run record 로 녹화해 주세요." });
            expect(run.events.some((event) => event.kind === "permission.asked")).toBe(false);
        }
        finally
        {
            // ⚠ 설정(`vitest.config.ts`)이 켠 값으로 되돌린다
            vi.unstubAllEnvs();
        }
    });

    it("서버가 다시 떠도 DB 에서 목록과 지난 이벤트가 돌아오고, 이어 말할 수 있다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const before = await watch(id);

        await before.until((event) => event.kind === "permission.asked");
        await answer(id, requestOf(before.events), "allow", config);
        await before.until((event) => event.kind === "session.finished");

        await flushSession(id);
        forgetSessions();

        expect((await listSessions(config)).map((summary) => summary.id)).toContain(id);

        const after = await watch(id);

        expect(after.events).toEqual(before.events);
        expect(await sendMessage(id, { text: "커밋해 줘" }, config)).toBe("sent");
        await after.until((event) => event.kind === "session.finished", 2);
    });

    it("이름을 바꾸면 목록에 바뀐 이름이 서고, 보관하면 목록에서 빠지며, 삭제하면 DB 에서 사라진다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");

        expect(await renameSession(id, "README 손보기", config)).toBe(true);
        expect((await listSessions(config)).find((summary) => summary.id === id)?.title).toBe("README 손보기");
        expect((await listSessions(config)).find((summary) => summary.id === id)?.status).toBe("waiting");

        await setSessionFlags(id, { archived: true }, config);
        expect((await listSessions(config)).some((summary) => summary.id === id)).toBe(false);
        expect((await listSessions(config, { archived: true })).some((summary) => summary.id === id)).toBe(true);

        expect(await deleteSession(id, config)).toBe(true);
        expect((await listSessions(config, { archived: true })).some((summary) => summary.id === id)).toBe(false);
        expect(await sendMessage(id, { text: "커밋해 줘" }, config)).toBe("missing");
    });

    it("없는 세션에는 이어 말할 수 없다", async () =>
    {
        expect(await sendMessage("00000000-0000-0000-0000-000000000000", { text: "안녕" }, config)).toBe("missing");
    });
});

describe("세션 DB · 백그라운드 작업 멈추기", () =>
{
    /** 실물 턴의 핸들을 흉내 낸다. 재생 턴에는 SDK 의 흐름이 없어서 핸들에 작업을 멈추는 함수가 없다 */
    const withStopper = async (stop: (taskId: string) => Promise<boolean>): Promise<string> =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");

        const turn = live().get(id)?.turn;

        if (turn !== undefined)
        {
            turn.stopTask = stop;
        }

        return id;
    };

    it("SDK 의 흐름이 없는 턴(재생)나 없는 세션의 작업은 멈추지 못한다", async () =>
    {
        const { id } = await startSession({ text: "고쳐 줘" }, config);
        const run = await watch(id);

        await run.until((event) => event.kind === "permission.asked");

        expect(await stopTask(id, "b1", config)).toBe(false);
        expect(await stopTask("00000000-0000-0000-0000-000000000000", "b1", config)).toBe(false);
    });

    it("실행되는 실물 턴이 아는 작업이면 SDK 에 작업 번호를 넘겨 멈추고 true, 모르는 작업이거나 SDK 가 거절하면 false 다", async () =>
    {
        const asked: Array<string> = [];
        const id = await withStopper(async (taskId) =>
        {
            asked.push(taskId);

            if (taskId === "broken")
            {
                throw new Error("No task found with ID: broken");
            }

            return taskId === "b1";
        });

        expect(await stopTask(id, "b1", config)).toBe(true);
        expect(await stopTask(id, "b9", config)).toBe(false);
        expect(await stopTask(id, "broken", config)).toBe(false);
        expect(asked).toEqual(["b1", "b9", "broken"]);
    });

    it("SDK 가 답하지 않으면 5초 기다린 뒤 false 로 끝낸다", async () =>
    {
        const id = await withStopper(() => new Promise<boolean>(() => undefined));

        vi.useFakeTimers();

        try
        {
            const stopped = stopTask(id, "b1", config);

            await vi.advanceTimersByTimeAsync(5000);
            expect(await stopped).toBe(false);
        }
        finally
        {
            vi.useRealTimers();
        }
    });
});
