import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { blankConfig, summaryVerdict } from "@os-playground/agents";
import { decodeRecording, fold, type Recording, type SessionEvent } from "@os-playground/session";
import { Result, Schema } from "effect";
import { afterAll, describe, expect, it, vi } from "vitest";

import { THREAD_FINISHED_TEXT } from "./channel-wake";
import { findRoot, localConfig } from "./config";
import { createAgent, hire } from "./instances";
import { createNormalizer } from "./normalize";
import { forgetSessions, live } from "./registry";
import { CHANNEL_TOOLS } from "./system-tools/channel";
import { DRIVE_TOOLS } from "./system-tools/drive";
import { SYSTEM_TOOLS } from "./system-tools/index";
import { sdkToolName } from "./system-tools/registry";
import { wakeByEvent } from "./wake";

/**
 * 실물 녹취 `20261105-075601`: 마케팅팀 채널에서 카피의 스레드가 끝나자 커널이 팀장(코디네이터)을 깨웠고, 팀장의 새 세션이 붙은
 * `thread-finished.json` 을 읽고 `summary_update` 로 채널 요약을 처음 썼다. Haiku 5.5 · 낮음 · 자동으로 한 번 돌려 떴다($0.0048).
 * 카피의 스레드는 모델 없이 장부에 적은 것이고, 녹취는 깨운 코디네이터의 세션 하나다.
 *
 * ⚠ 녹취를 다시 뜨면 아래의 도구 호출 차례 · 비용 · 판 번호가 바뀔 수 있다. 그때는 새 녹취를 보고 고친다.
 */
const FILE = "20261105-075601.jsonl";

const root = findRoot(process.cwd());
const places = { cwd: "/tmp/os-playground/homes/test", root };

const load = (): Recording =>
{
    const decoded = decodeRecording(readFileSync(join(root, "recordings", FILE), "utf8"), places);

    if (!decoded.ok)
    {
        throw new Error(`녹취를 읽지 못했다: ${FILE}`);
    }

    return decoded.recording;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 녹취의 `raw` 는 SDK 가 낸 메시지를 그대로 적은 것이다. 모양은 SDK 가 정했으므로 여기서 그 타입으로 읽는다 */
const asMessage = (raw: unknown): SDKMessage | undefined => (isRecord(raw) && "type" in raw ? (raw as SDKMessage) : undefined);

const recording = load();
const events = recording.entries.map((entry) => entry.event);
const calls = events.filter((event): event is Extract<SessionEvent, { kind: "tool.called" }> => event.kind === "tool.called");
const returned = (toolUseId: string): unknown =>
{
    const found = events.find((event) => event.kind === "tool.returned" && event.toolUseId === toolUseId);

    return found?.kind === "tool.returned" ? JSON.parse(found.output) : undefined;
};
const update = calls.find((call) => call.name === "mcp__os__summary_update");

const scratch = mkdtempSync(join(tmpdir(), "kernel-channel-recorded-"));

afterAll(() =>
{
    forgetSessions();
    rmSync(scratch, { recursive: true, force: true });
});

describe("실물 녹취 · 스레드가 끝나 깨어난 코디네이터가 채널 요약을 쓴다", () =>
{
    it("첫 말은 커널이 코디네이터를 깨우는 지시 그대로이고 thread-finished.json 이 붙었다. 그래서 재생이 같은 말로 이 녹취를 찾는다", () =>
    {
        expect(recording.header.prompt).toBe(THREAD_FINISHED_TEXT);
        expect(events[0]).toMatchObject({ kind: "user.said", text: THREAD_FINISHED_TEXT, options: { model: "haiku-5.5", effort: "low" }, attachments: [{ name: "thread-finished.json", mediaType: "application/json" }] });
    });

    it("팀장의 세션에는 os 서버가 붙고, 모델의 도구 목록에 드라이브 넷과 채널 넷(스레드 열기 · 요약 고치기를 함께)이 선다", () =>
    {
        const started = events.find((event) => event.kind === "session.started");

        // ⚠ 녹취를 뜬 때는 받은편지함 보고(`inbox.report`)가 아직 없었다. 그 뒤에 더한 도구는 이 녹취의 목록에 없다
        expect(started?.kind === "session.started" ? started.tools.filter((name) => name.startsWith("mcp__os__")).sort() : []).toEqual([...DRIVE_TOOLS, ...CHANNEL_TOOLS].map((tool) => sdkToolName(tool.name)).sort());
    });

    it("모델은 붙인 파일을 Read 로 읽고 summary_update 를 한 번 불러, 그 채널의 요약 판 1 을 2천 토큰 안에서 썼다", () =>
    {
        const result = update === undefined ? undefined : returned(update.toolUseId);
        const content = typeof update?.input.content === "string" ? update.input.content : "";

        expect(calls.map((call) => call.name)).toEqual(["Read", "Read", "mcp__os__summary_update"]);
        expect(String(calls[0]?.input.file_path)).toContain("thread-finished.json");
        expect(update?.input).toMatchObject({ channel: expect.stringMatching(/^team:/), baseVersion: 0 });
        expect(result).toMatchObject({ channel: update?.input.channel, path: ".channel/요약.md", version: 1 });
        expect(summaryVerdict(content).kind).toBe("fits");
        expect(content).toContain("## 결정");
        expect(content).toContain(".channel/스레드/2026-11-05-가을-캠페인-카피를-세-줄로-써-줘.md");
    });

    it("자동 방식에서 쓰는 도구인 summary_update 는 묻지 않고 자동의 분류기가 허용했다", () =>
    {
        const reasons = Object.fromEntries(recording.entries.flatMap((entry) =>
            (isRecord(entry.raw) && Array.isArray(entry.raw.tool_result_meta) ? entry.raw.tool_result_meta : []).flatMap((item: unknown) =>
                (isRecord(item) && typeof item.id === "string" && isRecord(item.permission_decision) ? [[item.id, item.permission_decision.reason_type]] : []))));

        expect(events.some((event) => event.kind === "permission.asked")).toBe(false);
        expect(reasons[update?.toolUseId ?? ""]).toBe("classifier");
        expect(fold(events).result?.costUsd).toBeLessThan(0.01);
    });

    it("녹취에서 모델이 넣은 값은 지금의 Effect Schema 를 지난다", () =>
    {
        for (const call of calls.filter((each) => each.name.startsWith("mcp__os__")))
        {
            const tool = SYSTEM_TOOLS.find((candidate) => sdkToolName(candidate.name) === call.name);

            expect(tool === undefined ? false : Result.isSuccess(Schema.decodeUnknownResult(tool.input)(call.input))).toBe(true);
        }
    });

    it("녹취의 SDK 메시지를 다시 옮기면 녹취에 적힌 사건이 그대로 나온다", () =>
    {
        const normalize = createNormalizer();

        for (const entry of recording.entries)
        {
            const message = asMessage(entry.raw);

            if (message !== undefined && message.type !== "stream_event")
            {
                expect(normalize(message)).toContainEqual(entry.event);
            }
        }
    });

    it("재생으로 코디네이터를 깨우면 같은 지시로 이 녹취를 찾아 summary_update 호출과 그 결과까지 다시 낸다", async () =>
    {
        vi.stubEnv("KERNEL_HOMES", join(scratch, "homes"));
        vi.stubEnv("KERNEL_WORKSPACES", join(scratch, "workspaces"));

        const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
        const lead = (await hire((await createAgent(blankConfig("팀장"), config)).id, { name: "팀장" }, config))?.id ?? "";
        const woke = await wakeByEvent(lead, { id: "channel/team:t1/thread/s1/0", text: THREAD_FINISHED_TEXT, body: "{}", target: "new_session", attachment: "thread-finished" }, config);
        const sessionId = woke.kind === "ran" ? woke.run.sessionId ?? "" : "";
        const replayed = (): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

        await vi.waitFor(() => expect(replayed().some((event) => event.kind === "session.finished")).toBe(true));
        vi.unstubAllEnvs();

        expect(replayed().filter((event) => event.kind === "tool.called").map((event) => (event.kind === "tool.called" ? event.name : ""))).toEqual(["Read", "Read", "mcp__os__summary_update"]);
        expect(fold(replayed()).status).toBe("finished");
    });
});
