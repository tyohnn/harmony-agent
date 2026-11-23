import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { blankConfig, roughTokens, SUMMARY_TOKEN_LIMIT } from "@os-playground/agents";
import { decodeRecording, fold, splitTurns, type Recording, type SessionEvent } from "@os-playground/session";
import { Result, Schema } from "effect";
import { afterAll, describe, expect, it, vi } from "vitest";

import { channelInfo, writeChannelFile } from "./channel-context";
import { channelSession, WAKE_TEXT } from "./channel-session";
import { EARLIER_WAKE_TEXTS } from "./wake-text";
import { channelFeed, postToChannel } from "./channels";
import { findRoot, localConfig, LOCAL_USER } from "./config";
import { createAgent, hire } from "./instances";
import { createNormalizer } from "./normalize";
import { forgetSessions, live } from "./registry";
import { SYSTEM_TOOLS } from "./system-tools/index";
import { sdkToolName } from "./system-tools/registry";
import { ledProjectInLedger } from "./testing/fixtures";
import { WITHDRAWN_TOOLS } from "./testing/withdrawn";

/**
 * 실물 녹화 둘(10c-5): 마케팅팀 채널(팀장 · 카피)에서 코디네이터의 채널 세션이 채널마다 하나로 실행된다.
 *
 * - `20261105-213334` 팀장의 채널 세션. 사람이 본문에 멘션 없이 남긴 「이번 주에 할 일을 한 줄로 알려 줘」로 열렸고 팀장은 도구 없이 한 줄로 답했다
 *   (그 답이 그 메시지의 스레드에 팀장의 말로 선다). 둘째 턴은 카피가 `thread_done` 으로 스레드를 끝내자 커널이 늘 같은 말(`WAKE_TEXT`)로 실행한
 *   턴이다. 브리핑의 「끝난 스레드」에 결과와 카피의 마지막 답이 실렸고, 팀장은 요약을 `drive_read` 로 다시 읽은 뒤 `summary_update` 로 버전 2 를 썼다.
 * - `20261105-213338` 카피의 스레드 세션. 사람이 「@카피 … 다 쓰면 그 한 줄을 결과로 thread_done 을 호출해 끝내 줘」를 남겼고, 카피는 `thread_done` 을
 *   한 번 호출해 스레드를 끝냈다.
 *
 * Haiku 5.5 · 사람의 메시지는 낮음, 실행한 턴은 기본(중간) · 자동으로 한 번 돌려 떴다. 셋을 합쳐 $0.0160 이다.
 *
 * ⚠ 녹화를 다시 뜨면 아래의 도구 호출 턴 · 비용 · 글이 바뀔 수 있다. 그때는 새 녹화를 보고 고친다.
 */
const FILES = { channel: "20261105-213334.jsonl", copy: "20261105-213338.jsonl" } as const;
const ASK = "이번 주에 할 일을 한 줄로 알려 줘";
const MENTION = "@카피 가을 캠핑 광고 카피를 한 줄만 써서 답해 줘. 다 쓰면 그 한 줄을 결과로 thread_done 을 불러 끝내 줘. 다른 도구는 쓰지 마.";

// ⚠ 옛 이벤트 녹화의 재생을 잰다. 같은 말로 뜬 테이프(`recordings/channel-coordinator`)가 카피의 스레드를 가로채지 않게 테이프 길을 끈다(2026-11-10)
vi.stubEnv("KERNEL_TURN_PROXY", "off");

const root = findRoot(process.cwd());
const places = { cwd: "/tmp/os-playground/homes/test", root };

const load = (file: string): Recording =>
{
    const decoded = decodeRecording(readFileSync(join(root, "recordings", file), "utf8"), places);

    if (!decoded.ok)
    {
        throw new Error(`녹화를 읽지 못했다: ${file}`);
    }

    return decoded.recording;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 녹화의 `raw` 는 SDK 가 낸 메시지를 그대로 적은 것이다. 모양은 SDK 가 정했으므로 여기서 그 타입으로 읽는다 */
const asMessage = (raw: unknown): SDKMessage | undefined => (isRecord(raw) && "type" in raw ? (raw as SDKMessage) : undefined);

type Called = Extract<SessionEvent, { kind: "tool.called" }>;

const callsOf = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<Called> => events.filter((event): event is Called => event.kind === "tool.called");

const briefedOf = (events: ReadonlyArray<SessionEvent>): string => events.flatMap((event) => (event.kind === "channel.briefed" ? [event.text] : []))[0] ?? "";

const recordings = { channel: load(FILES.channel), copy: load(FILES.copy) };
const [asked, woken] = splitTurns(recordings.channel).map((turn) => turn.entries.map((entry) => entry.event));
const askedEvents = asked ?? [];
const wokenEvents = woken ?? [];
const copyEvents = recordings.copy.entries.map((entry) => entry.event);
const done = callsOf(copyEvents).find((call) => call.name === "mcp__os__thread_done");
const update = callsOf(wokenEvents).find((call) => call.name === "mcp__os__summary_update");

const scratch = mkdtempSync(join(tmpdir(), "kernel-channel-session-recorded-"));

afterAll(() =>
{
    forgetSessions();
    rmSync(scratch, { recursive: true, force: true });
});

describe("실물 녹화 · 팀장의 채널 세션이 사람의 메시지에 답하고, 팀원이 스레드를 끝내자 깨어 결과를 받는다", () =>
{
    it("팀장의 채널 세션은 사람이 멘션 없이 남긴 말 그대로 열렸고, 그 말에는 그 스레드와 남긴 사람이 실렸다. 첫 턴의 브리핑은 채널 · 요약 · 받은 말과 답이 설 스레드를 실었고(녹화를 뜬 날의 캔버스 단락은 단언하지 않는다) 팀장은 도구 없이 한 줄로 답했다", () =>
    {
        const said = recordings.channel.entries.map((entry) => entry.event).find((event) => event.kind === "user.said");

        expect(recordings.channel.header.prompt).toBe(ASK);
        expect(said).toMatchObject({ text: ASK, options: { model: "haiku-5.5", effort: "low" }, inbound: { threadId: expect.any(String), person: { userId: LOCAL_USER.id, name: "나" } } });
        expect(briefedOf(askedEvents)).toContain("## 채널 요약(.channel/요약.md)");
        expect(briefedOf(askedEvents)).toMatch(/- 보낸 이: 나\(사람, 스레드 「이번 주에 할 일을 한 줄로 알려 줘」, thread=[0-9a-f-]{36}\)/);
        expect(briefedOf(askedEvents)).toContain("에 너의 메시지로 선다.");
        expect(callsOf(askedEvents)).toEqual([]);
        expect(fold(askedEvents).result).toMatchObject({ isError: false });
    });

    it("카피는 thread_done 을 한 번 호출해 결과 한 줄로 스레드를 끝냈고, 그 스레드의 대화에 「완료했어요: …」 한 줄이 선다", () =>
    {
        const result = typeof done?.input.result === "string" ? done.input.result : "";

        expect(callsOf(copyEvents).map((call) => call.name)).toEqual(["mcp__os__thread_done"]);
        expect(result).toContain("가을 캠핑");
        expect(briefedOf(copyEvents)).toContain("- mcp__os__thread_done: 맡은 일을 마쳤으면 결과 한두 줄로 이 스레드를 끝낸다");
        expect(fold(copyEvents).turns.filter((turn) => turn.kind === "notice").map((turn) => (turn.kind === "notice" ? turn.text : ""))).toContain(`완료했어요: ${result}`);
    });

    it("카피의 턴이 끝나자 팀장의 채널 세션이 늘 같은 말(WAKE_TEXT)로 깨어났고, 브리핑의 끝난 스레드에 결과와 마지막 답이 실렸다. 팀장은 요약을 다시 읽고 summary_update 로 버전 2 를 2천 토큰 안에서 썼다", () =>
    {
        const content = typeof update?.input.content === "string" ? update.input.content : "";

        // 녹화를 뜬 날의 실행하는 말이다. 지금의 말(`WAKE_TEXT`)과 같은 말로 쳐서 재생한다
        expect(splitTurns(recordings.channel).map((turn) => turn.said)).toEqual([ASK, EARLIER_WAKE_TEXTS[0]]);
        expect(briefedOf(wokenEvents)).toContain("## 끝난 스레드");
        expect(briefedOf(wokenEvents)).toContain("  - 마지막 답: 가을 캠핑 광고 카피 한 줄을 썼고");
        expect(callsOf(wokenEvents).map((call) => call.name)).toEqual(["mcp__os__drive_read", "mcp__os__summary_update"]);
        expect(update?.input).toMatchObject({ channel: expect.stringMatching(/^team:/), baseVersion: 1 });
        // ⚠ summary_update 는 녹화를 뜬 날의 도구다. 2026-11-06 에 메모리 도구로 갈음해 걷었고 재생은 녹화의 호출을 그대로 낸다
        expect(roughTokens(content)).toBeLessThanOrEqual(SUMMARY_TOKEN_LIMIT);
        expect(content).toContain("가을 캠핑 광고 카피");
    });

    it("쓰는 도구(thread_done · summary_update)는 자동의 분류기가 묻지 않고 허용했고, 셋을 합쳐 2센트를 넘지 않았다", () =>
    {
        const reasons = Object.fromEntries([...recordings.channel.entries, ...recordings.copy.entries].flatMap((entry) =>
            (isRecord(entry.raw) && Array.isArray(entry.raw.tool_result_meta) ? entry.raw.tool_result_meta : []).flatMap((item: unknown) =>
                (isRecord(item) && typeof item.id === "string" && isRecord(item.permission_decision) ? [[item.id, item.permission_decision.reason_type]] : []))));
        const costs = [askedEvents, wokenEvents, copyEvents].map((events) => fold(events).result?.costUsd ?? 1);

        expect([done, update].map((call) => reasons[call?.toolUseId ?? ""])).toEqual(["classifier", "classifier"]);
        expect([...askedEvents, ...wokenEvents, ...copyEvents].some((event) => event.kind === "permission.asked")).toBe(false);
        expect(costs.reduce((sum, cost) => sum + cost, 0)).toBeLessThan(0.02);
    });

    it("녹화에서 모델이 넣은 값은 지금의 Effect Schema 를 지난다. 걷은 팀 채널 · 공간(team:, 2026-11-20)을 가리킨 값만 이제 꼴에서 막힌다", () =>
    {
        const walked = (call: Called): boolean => isRecord(call.input) && [call.input.space, call.input.channel].some((value) => typeof value === "string" && value.startsWith("team:"));

        for (const call of callsOf([...askedEvents, ...wokenEvents, ...copyEvents]).filter((each) => each.name.startsWith("mcp__os__") && !WITHDRAWN_TOOLS.has(each.name)))
        {
            const tool = SYSTEM_TOOLS.find((candidate) => sdkToolName(candidate.name) === call.name);

            expect(tool === undefined ? false : Result.isSuccess(Schema.decodeUnknownResult(tool.input)(call.input))).toBe(!walked(call));
        }
    });

    it("녹화의 SDK 메시지를 다시 옮기면 녹화에 적힌 이벤트가 그대로 나온다", () =>
    {
        for (const recording of [recordings.channel, recordings.copy])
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
        }
    });

    it("재생으로 같은 말을 남기면 팀장의 채널 세션이 그 말로 첫 턴을 찾아 답이 그 스레드에 팀장의 말로 서고, 카피의 스레드가 thread_done 의 처리기를 다시 호출해 스레드가 끝나며, 팀장의 채널 세션이 깨어 summary_update 까지 다시 낸다", async () =>
    {
        vi.stubEnv("KERNEL_HOMES", join(scratch, "homes"));
        vi.stubEnv("KERNEL_WORKSPACES", join(scratch, "workspaces"));

        const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
        const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";
        const lead = await deploy("팀장");
        const copy = await deploy("카피");
        // ⚠ 뜰 때는 팀 채널이었다. 팀을 걷어(2026-11-20) 같은 구성의 프로젝트 채널에서 재생한다. 재생은 말로 녹화를 찾으므로 채널의 종류와 상관없다
        const scope = { kind: "project", projectId: await ledProjectInLedger(config, "마케팅", { coordinator: lead, invitees: [copy] }) } as const;
        await writeChannelFile(scope, { path: ".channel/요약.md", content: "## 진행 중\n- 가을 캠핑 광고 카피(카피)" }, { type: "user_actor", userId: LOCAL_USER.id }, config, new Date());

        const replayed = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];
        const ends = (sessionId: string): number => replayed(sessionId).filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length;
        const first = await postToChannel(scope, { text: ASK }, config);
        const channelId = first.kind === "posted" ? first.sessionId ?? "" : "";

        await vi.waitFor(() => expect(ends(channelId)).toBe(1));

        const answered = (await channelFeed(scope, config))?.posts.find((post) => post.id === (first.kind === "posted" ? first.id : ""))?.threads[0];
        const mentioned = await postToChannel(scope, { text: MENTION }, config);
        const copyId = mentioned.kind === "posted" ? mentioned.sessionId ?? "" : "";

        await vi.waitFor(() => expect(ends(copyId)).toBe(1));
        await vi.waitFor(() => expect(ends(channelId)).toBe(2));
        vi.unstubAllEnvs();

        const info = await channelInfo(scope, config);
        const closures = await config.store.listThreadClosures(config.tenantId, [mentioned.kind === "posted" ? mentioned.id : ""]);

        expect((info === undefined ? undefined : await channelSession(info, config))?.id).toBe(channelId);
        expect(answered).toMatchObject({ instanceId: lead, sessionId: channelId, lines: [{ role: "human", text: ASK }, { role: "coordinator", who: "팀장", text: fold(askedEvents).result === undefined ? "" : expect.stringContaining("카피") }] });
        expect(closures).toMatchObject([{ by: { type: "instance", instanceId: copy }, result: done?.input.result }]);
        expect(replayed(channelId).filter((event) => event.kind === "user.said").map((event) => (event.kind === "user.said" ? event.text : ""))).toEqual([ASK, WAKE_TEXT]);
        expect(replayed(channelId).find((event) => event.kind === "channel.noted")).toMatchObject({ agent: "카피", result: done?.input.result });
        expect(callsOf(replayed(channelId)).map((call) => call.name)).toEqual(["mcp__os__drive_read", "mcp__os__summary_update"]);
        expect(fold(replayed(channelId)).status).toBe("finished");
    });
});
