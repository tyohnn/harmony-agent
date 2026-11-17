import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { SDKMessage, SessionKey } from "@anthropic-ai/claude-agent-sdk";
import { memoryStore } from "@os-playground/agents";
import { decodeRecording, type SessionEvent } from "@os-playground/session";
import { afterAll, describe, expect, it } from "vitest";

import { localConfig } from "./config";
import { runReal, type RealTurn } from "./real";
import type { RunContext } from "./run";
import { inlineHost } from "./runner/host";
import type { SdkQuery } from "./runner/sdk";
import { chunkEntries, localTranscriptPath, transcriptLink } from "./runner/transcript";
import type { FromRunner } from "./runner/wire";
import { fakeSdk } from "./testing/fake-sdk";
import { TRANSCRIPT_BATCH_LIMIT, TRANSCRIPT_BYTES_LIMIT, transcriptAnswer, turnTranscripts } from "./transcripts";

/**
 * 대화 기록 옮겨 적기(2026-11-06). 실행기가 SDK 의 `sessionStore` 로 기록을 서버의 DB 에 적고, `resume` 할 때 DB 에서 받는지를 모델 없이 확인한다.
 * 턴이 다른 기계에서 이어져도 같은 대화를 잇기 위한 길이다.
 */
const root = mkdtempSync(join(tmpdir(), "os-playground-transcripts-"));
const config = localConfig({ PATH: process.env.PATH ?? "", CLAUDE_API_KEY: "키" }, root);
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

afterAll(() => rmSync(root, { recursive: true, force: true }));

const header = { kind: "header", version: 1, prompt: "README 고쳐 줘", model: "claude-sonnet-5-5", recordedAt: "2026-11-06T22:00:00.000Z", sdkVersion: "0.3.318" } as const;

const opened = async (): Promise<{ readonly store: ReturnType<typeof memoryStore>; readonly sessionId: string }> =>
{
    const store = memoryStore();
    const sessionId = crypto.randomUUID();

    await store.createSession({ id: sessionId, tenantId: A, header, createdAt: "2026-11-06T22:00:00.000Z" });

    return { store, sessionId };
};

/** 녹화에서 꺼낸 SDK 의 결과 메시지. 서버는 이것을 받아 `session.finished` 를 낸다 */
const recordedResult = (): SDKMessage =>
{
    const repo = fileURLToPath(new URL("../../..", import.meta.url));
    const decoded = decodeRecording(readFileSync(join(repo, "recordings", "20261105-042952.jsonl"), "utf8"), { cwd: root, root: repo });
    const raw = decoded.ok ? decoded.recording.entries.find((entry) => entry.event.kind === "session.finished")?.raw : undefined;

    if (typeof raw !== "object" || raw === null || !("type" in raw) || raw.type !== "result")
    {
        throw new Error("녹화에 결과가 없어요.");
    }

    return JSON.parse(JSON.stringify(raw));
};

const result = recordedResult();

const contextOf = (emitted: Array<SessionEvent>): RunContext => ({
    prompt: "이어서 해 줘",
    cwd: root,
    signal: new AbortController().signal,
    emit: (event) => emitted.push(event),
    ask: async () => "allow",
    askQuestion: async () => undefined,
});

const key = (sessionId: string, subpath?: string): SessionKey => ({ projectKey: "-tmp-work", sessionId, ...(subpath === undefined ? {} : { subpath }) });

describe("대화 기록 옮겨 적기", () =>
{
    it("실행기가 SDK 의 sessionStore 로 적은 기록은 그 세션의 DB 에 서고, 다음 턴의 resume 은 DB 의 기록을 받는다", async () =>
    {
        const { store, sessionId } = await opened();
        const turn: RealTurn = { attachments: [], excerpts: [], onInterrupt: () => undefined, transcripts: turnTranscripts(sessionId, { store, tenantId: A }) };
        const loaded: Array<unknown> = [];
        const writing: SdkQuery = (params) =>
        {
            const sessionStore = params.options.sessionStore;

            return Object.assign((async function* (): AsyncGenerator<SDKMessage>
            {
                loaded.push(await sessionStore?.load(key("sdk-1")));
                await sessionStore?.append(key("sdk-1"), [{ type: "user", uuid: "u-1", message: { role: "user", content: "이어서 해 줘" } }]);
                await sessionStore?.append(key("sdk-1"), [{ type: "assistant", uuid: "a-1" }, { type: "user", uuid: "u-1" }]);
                yield result;
            })(), { interrupt: async () => undefined, stopTask: async () => undefined, getContextUsage: fakeSdk([]).sdk({ prompt: "", options: {} }).getContextUsage });
        };

        await runReal(contextOf([]), config, turn, inlineHost(writing));

        expect(loaded).toEqual([null]);
        expect(await store.loadTranscript(A, sessionId, { sdkSessionId: "sdk-1" })).toEqual([
            { type: "user", uuid: "u-1", message: { role: "user", content: "이어서 해 줘" } },
            { type: "assistant", uuid: "a-1" },
        ]);

        await runReal(contextOf([]), config, turn, inlineHost(writing));

        expect(loaded[1]).toEqual([{ type: "user", uuid: "u-1", message: { role: "user", content: "이어서 해 줘" } }, { type: "assistant", uuid: "a-1" }]);
    });

    it("턴에 DB 를 주지 않으면 명세가 기록 옮겨 적기를 켜지 않고, SDK 에 sessionStore 를 넘기지 않는다", async () =>
    {
        const fake = fakeSdk([{ kind: "message", message: result }]);

        await runReal(contextOf([]), config, { attachments: [], excerpts: [], onInterrupt: () => undefined }, inlineHost(fake.sdk));

        expect(fake.options[0]?.sessionStore).toBeUndefined();
    });

    it("서버는 실행기가 보낸 키를 그 턴의 세션 아래에서만 읽고 쓴다. 남의 조직의 세션은 키가 같아도 닿지 않는다", async () =>
    {
        const { store, sessionId } = await opened();
        const mine = turnTranscripts(sessionId, { store, tenantId: A });
        const theirs = turnTranscripts(sessionId, { store, tenantId: B });
        const append = (entries: ReadonlyArray<unknown>): Extract<FromRunner, { type: "transcript.append" }> => ({ type: "transcript.append", id: "1", key: { sdkSessionId: "sdk-1" }, entries });

        expect(await transcriptAnswer(mine, append([{ type: "user", uuid: "u-1" }]))).toEqual({ type: "transcript.saved", id: "1", ok: true });
        expect(await transcriptAnswer(theirs, append([{ type: "user", uuid: "u-2" }]))).toEqual({ type: "transcript.saved", id: "1", ok: false });
        expect(await transcriptAnswer(theirs, { type: "transcript.load", id: "2", key: { sdkSessionId: "sdk-1" } })).toMatchObject({ type: "transcript.loaded", id: "2", entries: null });
        expect(await transcriptAnswer(mine, { type: "transcript.load", id: "2", key: { sdkSessionId: "sdk-1" } })).toEqual({ type: "transcript.loaded", id: "2", entries: [{ type: "user", uuid: "u-1" }] });
    });

    it("DB 에 없는 키를 물으면 그 세션 아래 기록이 한 줄도 없을 때만 「이 경로 전에 연 세션」이라고 함께 답한다", async () =>
    {
        const { store, sessionId } = await opened();
        const mine = turnTranscripts(sessionId, { store, tenantId: A });
        const load = { type: "transcript.load", id: "3", key: { sdkSessionId: "sdk-old" } } as const;

        expect(await transcriptAnswer(mine, load)).toEqual({ type: "transcript.loaded", id: "3", entries: null, legacy: true });

        await store.appendTranscript(A, sessionId, { sdkSessionId: "sdk-new" }, [{ type: "user", uuid: "u-1" }]);

        expect(await transcriptAnswer(mine, load)).toEqual({ type: "transcript.loaded", id: "3", entries: null });
    });

    it("텍스트 속의 NUL 은 대체 문자로 바꿔 적는다. Postgres 가 배치 전체를 거절해 기록에 구멍이 나지 않게 한다", async () =>
    {
        const { store, sessionId } = await opened();
        const mine = turnTranscripts(sessionId, { store, tenantId: A });

        expect(await transcriptAnswer(mine, { type: "transcript.append", id: "1", key: { sdkSessionId: "sdk-1" }, entries: [{ type: "user", uuid: "u-1", content: ["바이너리\u0000끝"] }] })).toEqual({ type: "transcript.saved", id: "1", ok: true });
        expect(await store.loadTranscript(A, sessionId, { sdkSessionId: "sdk-1" })).toEqual([{ type: "user", uuid: "u-1", content: ["바이너리\uFFFD끝"] }]);
    });

    it("모양이 틀린 줄 · 줄 수나 바이트가 상한을 넘는 배치 · 빈 키는 적지 않고 거절로 답한다", async () =>
    {
        const { store, sessionId } = await opened();
        const mine = turnTranscripts(sessionId, { store, tenantId: A });
        const append = (entries: ReadonlyArray<unknown>, sdkSessionId = "sdk-1"): Extract<FromRunner, { type: "transcript.append" }> => ({ type: "transcript.append", id: "1", key: { sdkSessionId }, entries });
        const refused = { type: "transcript.saved", id: "1", ok: false };

        expect(await transcriptAnswer(mine, append([{ type: "user" }, "줄이 아니에요"]))).toEqual(refused);
        expect(await transcriptAnswer(mine, append([{ type: 3 }]))).toEqual(refused);
        expect(await transcriptAnswer(mine, append([{ type: "user", uuid: 7 }]))).toEqual(refused);
        expect(await transcriptAnswer(mine, append(Array.from({ length: TRANSCRIPT_BATCH_LIMIT + 1 }, () => ({ type: "user" }))))).toEqual(refused);
        expect(await transcriptAnswer(mine, append([{ type: "user" }], ""))).toEqual(refused);
        expect(await transcriptAnswer(mine, append([{ type: "user", text: "가".repeat(TRANSCRIPT_BYTES_LIMIT) }]))).toEqual(refused);
        expect(await transcriptAnswer(undefined, append([{ type: "user" }]))).toEqual(refused);
        expect(await store.loadTranscript(A, sessionId, { sdkSessionId: "sdk-1" })).toBeUndefined();
    });
});

describe("실행기 쪽 기록", () =>
{
    it("이 경로 전에 연 세션(DB 에 기록이 한 줄도 없다)이면 디스크의 기록을 DB 에 올린 뒤 그것으로 이어 간다", async () =>
    {
        const claudeDir = mkdtempSync(join(tmpdir(), "os-playground-claude-"));
        const path = localTranscriptPath(key("sdk-old"), { CLAUDE_CONFIG_DIR: claudeDir }) ?? "";
        const sent: Array<FromRunner> = [];
        let next = 0;
        const link = transcriptLink((message) =>
        {
            sent.push(message);
            queueMicrotask(() => link.settle(`${next - 1}`, message.type === "transcript.load" ? "legacy" : true));
        }, { CLAUDE_CONFIG_DIR: claudeDir }, () => `${next++}`);

        mkdirSync(join(claudeDir, "projects", "-tmp-work"), { recursive: true });
        writeFileSync(path, `${JSON.stringify({ type: "user", uuid: "u-old" })}\n{"type":"assistant","uu\n`);

        expect(await link.store.load(key("sdk-old"))).toEqual([{ type: "user", uuid: "u-old" }]);
        expect(sent.map((message) => message.type)).toEqual(["transcript.load", "transcript.append"]);
        expect(sent[1]).toMatchObject({ key: { sdkSessionId: "sdk-old" }, entries: [{ type: "user", uuid: "u-old" }] });

        rmSync(claudeDir, { recursive: true, force: true });
    });

    it("DB 에 기록이 있는 세션이면 그 키가 DB 에 없어도 디스크를 읽지 않는다. 꾸며 낸 세션 번호로 남의 기록을 옮기지 못한다", async () =>
    {
        const claudeDir = mkdtempSync(join(tmpdir(), "os-playground-claude-"));
        const sent: Array<FromRunner> = [];
        let next = 0;
        const link = transcriptLink((message) =>
        {
            sent.push(message);
            queueMicrotask(() => link.settle(`${next - 1}`, null));
        }, { CLAUDE_CONFIG_DIR: claudeDir }, () => `${next++}`);

        mkdirSync(join(claudeDir, "projects", "-tmp-work"), { recursive: true });
        writeFileSync(localTranscriptPath(key("someone-else"), { CLAUDE_CONFIG_DIR: claudeDir }) ?? "", `${JSON.stringify({ type: "user", uuid: "남의-줄" })}\n`);

        expect(await link.store.load(key("someone-else"))).toBeNull();
        expect(sent.map((message) => message.type)).toEqual(["transcript.load"]);

        rmSync(claudeDir, { recursive: true, force: true });
    });

    it("디스크의 기록은 바이트 상한 안의 배치로 나눠 올린다. 상한보다 큰 줄 하나는 그 줄만으로 한 배치다", () =>
    {
        const small = { type: "user", text: "가".repeat(10) };
        const big = { type: "user", text: "나".repeat(100) };

        expect(chunkEntries([small, small, big, small], 80).map((chunk) => chunk.length)).toEqual([2, 1, 1]);
        expect(chunkEntries([])).toEqual([]);
    });

    it("DB 에도 디스크에도 없으면 null 이고, 서버가 쓰기를 거절하면 던져 SDK 가 다시 보내게 한다", async () =>
    {
        let next = 0;
        const link = transcriptLink((message) => queueMicrotask(() => link.settle(`${next - 1}`, message.type === "transcript.load" ? "legacy" : false)), { CLAUDE_CONFIG_DIR: join(root, "없는-폴더") }, () => `${next++}`);

        expect(await link.store.load(key("sdk-new"))).toBeNull();
        await expect(link.store.append(key("sdk-new"), [{ type: "user" }])).rejects.toThrow("서버가 대화 기록을 적지 못했어요");
    });

    it("디스크를 읽을 때 키가 기록 폴더 밖을 가리키면 읽지 않는다", () =>
    {
        const env = { CLAUDE_CONFIG_DIR: "/claude" };

        expect(localTranscriptPath(key("sdk-1"), env)).toBe("/claude/projects/-tmp-work/sdk-1.jsonl");
        expect(localTranscriptPath(key("sdk-1", "subagents/agent-a1"), env)).toBe("/claude/projects/-tmp-work/sdk-1/subagents/agent-a1.jsonl");
        expect(localTranscriptPath(key("../../etc/passwd"), env)).toBeUndefined();
        expect(localTranscriptPath({ projectKey: "..", sessionId: "sdk-1" }, env)).toBeUndefined();
        expect(localTranscriptPath(key("sdk-1", "../../x"), env)).toBeUndefined();
        expect(localTranscriptPath(key("sdk-1", "/abs"), env)).toBeUndefined();
    });
});
