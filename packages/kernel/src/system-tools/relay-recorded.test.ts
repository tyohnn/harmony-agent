import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { blankConfig } from "@os-playground/agents";
import { decodeRecording, fold, splitTurns, type Recording, type SessionEvent } from "@os-playground/session";
import { Result, Schema } from "effect";
import { afterAll, describe, expect, it, vi } from "vitest";

import { channelInfo } from "../channel-context";
import { channelSession } from "../channel-session";
import { postToChannel } from "../channels";
import { findRoot, localConfig } from "../config";
import { createAgent, hire } from "../instances";
import { createNormalizer } from "../normalize";
import { forgetSessions, live } from "../registry";
import { SYSTEM_TOOLS } from "./index";
import { sdkToolName } from "./registry";
import { ledProjectInLedger } from "../testing/fixtures";
import { WITHDRAWN_TOOLS } from "../testing/withdrawn";

/**
 * 실물 녹화 셋(10c-4): 마케팅팀 채널에서 사람이 「@카피 … 코디네이터에게 리서처한테서 근거를 받아 달라고 전해 줘」를 남겼다.
 *
 * - `20261105-101839` 카피의 스레드 세션. `coordinator_send` 로 팀장에게 말을 전했다(턴 1). 팀장이 `thread_send` 로 돌려보낸 답을
 *   받은 둘째 턴도 같은 녹화에 있다.
 * - `20261105-101844` 팀장의 채널 세션(뜰 때는 그날 채널 세션이었다). 카피가 전한 말로 열렸고, 리서처에게 `thread_open` 으로 새 스레드를 열어
 *   조사를 맡긴 뒤 카피의 스레드에 `thread_send` 로 맡겼다고 돌려보냈다. 채널마다 하나가 된 뒤(10c-5)에도 재생은 같은 말로 이 턴을 찾는다.
 * - `20261105-101852` 팀장이 연 리서처의 스레드 세션. 위임장에 사슬의 꼬리표(두 번째로 전한 말)가 실렸다. 팀 공간에 결과를 쓰려던
 *   `drive_write` 는 팀원이라 거절됐다.
 *
 * Haiku 5.5 · 낮음 · 자동으로 한 번 돌려 떴다. 셋과 카피의 둘째 턴을 합쳐 $0.0202 다. 리서처의 스레드가 12턴을 돌아 셋 가운데 가장 컸다.
 *
 * ⚠ 녹화를 다시 뜨면 아래의 도구 호출 턴 · 비용 · 글이 바뀔 수 있다. 그때는 새 녹화를 보고 고친다.
 */
const FILES = { copy: "20261105-101839.jsonl", day: "20261105-101844.jsonl", research: "20261105-101852.jsonl" } as const;

// ⚠ 옛 이벤트 녹화의 재생을 잰다. 테이프(`recordings/channel-relay`)가 같은 말로 세션을 가로채지 않게 테이프 길을 끈다(2026-11-10)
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

const eventsOf = (recording: Recording): ReadonlyArray<SessionEvent> => recording.entries.map((entry) => entry.event);

const callsOf = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<Called> => events.filter((event): event is Called => event.kind === "tool.called");

const returnedOf = (events: ReadonlyArray<SessionEvent>, toolUseId: string): Extract<SessionEvent, { kind: "tool.returned" }> | undefined =>
    events.find((event): event is Extract<SessionEvent, { kind: "tool.returned" }> => event.kind === "tool.returned" && event.toolUseId === toolUseId);

const parsed = (text: string | undefined): unknown =>
{
    try
    {
        return text === undefined ? undefined : JSON.parse(text);
    }
    catch
    {
        return undefined;
    }
};

const recordings = { copy: load(FILES.copy), day: load(FILES.day), research: load(FILES.research) };
const [copyFirst, copySecond] = splitTurns(recordings.copy);
const copyEvents = copyFirst?.entries.map((entry) => entry.event) ?? [];
const dayEvents = eventsOf(recordings.day);
const researchEvents = eventsOf(recordings.research);
const send = callsOf(copyEvents).find((call) => call.name === "mcp__os__coordinator_send");
const forward = callsOf(dayEvents).find((call) => call.name === "mcp__os__thread_send");
const open = callsOf(dayEvents).find((call) => call.name === "mcp__os__thread_open");

const scratch = mkdtempSync(join(tmpdir(), "kernel-relay-recorded-"));

afterAll(() =>
{
    forgetSessions();
    rmSync(scratch, { recursive: true, force: true });
});

describe("실물 녹화 · 팀원이 코디네이터에게 전하고 코디네이터의 채널 세션이 다른 팀원에게 넘긴다", () =>
{
    it("카피의 첫 턴은 사람이 카피를 멘션한 말이고, 모델은 coordinator_send 를 한 번 호출해 팀장에게 전했다. 답에는 받는 이와 남은 횟수가 실렸다", () =>
    {
        expect(recordings.copy.header.prompt).toContain("코디네이터에게 리서처한테서 근거를 받아 달라고 전해 줘");
        expect(eventsOf(recordings.copy)[0]).toMatchObject({ kind: "user.said", options: { model: "haiku-5.5", effort: "low" } });
        expect(eventsOf(recordings.copy)[0]).not.toHaveProperty("relay");
        expect(callsOf(copyEvents).map((call) => call.name)).toEqual(["mcp__os__coordinator_send"]);
        expect(parsed(returnedOf(copyEvents, send?.toolUseId ?? "")?.output)).toMatchObject({ to: "팀장", queued: false, left: 2 });
    });

    it("팀장의 채널 세션은 카피가 전한 말 그대로로 열렸고, 꼬리표는 카피 · 카피의 스레드 · 첫 번째로 전한 말이다. 그래서 재생이 같은 말로 이 녹화를 찾는다", () =>
    {
        expect(recordings.day.header.prompt).toBe(send?.input.text);
        expect(dayEvents[0]).toMatchObject({ kind: "user.said", text: send?.input.text, relay: { via: "coordinator.send", from: { name: "카피" }, hops: 1 }, options: { model: "haiku-5.5", effort: "low" } });
        expect(dayEvents.find((event) => event.kind === "channel.briefed")).toMatchObject({ mode: "day", text: expect.stringContaining("## 받은 말") });
    });

    it("팀장은 리서처에게 thread_open 으로 새 스레드를 열어 조사를 맡기고, 카피의 스레드에 thread_send 로 맡겼다고 돌려보냈다. 둘 다 두 번째로 전한 말이다", () =>
    {
        expect(callsOf(dayEvents).map((call) => call.name)).toEqual(["Bash", "mcp__os__thread_open", "mcp__os__thread_send"]);
        expect(open?.input).toMatchObject({ member: "리서처" });
        expect(forward?.input).toMatchObject({ member: "카피", thread: dayEvents[0]?.kind === "user.said" ? dayEvents[0].relay?.threadId : "" });
        expect(parsed(returnedOf(dayEvents, forward?.toolUseId ?? "")?.output)).toMatchObject({ to: "카피", left: 1 });
        expect(copySecond?.said).toBe(forward?.input.text);
        expect(eventsOf(recordings.copy).filter((event) => event.kind === "user.said")[1]).toMatchObject({ text: forward?.input.text, relay: { via: "thread.send", from: { name: "팀장" }, hops: 2 } });
        expect(researchEvents[0]).toMatchObject({ kind: "user.said", text: open?.input.brief, relay: { via: "thread.open", from: { name: "팀장" }, hops: 2 } });
    });

    it("팀원인 리서처가 팀 공간에 결과를 쓰려던 drive_write 는 거절됐다", () =>
    {
        const write = callsOf(researchEvents).find((call) => call.name === "mcp__os__drive_write");

        expect(write?.input).toMatchObject({ space: expect.stringMatching(/^team:/), path: "drafts/20대캠핑근거.md" });
        expect(returnedOf(researchEvents, write?.toolUseId ?? "")).toMatchObject({ isError: true, output: expect.stringContaining("쓸 수 없어요") });
    });

    it("말을 전하는 도구는 쓰는 도구라 자동의 분류기가 묻지 않고 허용했고, 턴마다 1센트를 넘지 않았다", () =>
    {
        const reasons = Object.fromEntries([...recordings.copy.entries, ...recordings.day.entries].flatMap((entry) =>
            (isRecord(entry.raw) && Array.isArray(entry.raw.tool_result_meta) ? entry.raw.tool_result_meta : []).flatMap((item: unknown) =>
                (isRecord(item) && typeof item.id === "string" && isRecord(item.permission_decision) ? [[item.id, item.permission_decision.reason_type]] : []))));

        expect([send, open, forward].map((call) => reasons[call?.toolUseId ?? ""])).toEqual(["classifier", "classifier", "classifier"]);
        expect([...copyEvents, ...dayEvents].some((event) => event.kind === "permission.asked")).toBe(false);
        expect([fold(copyEvents).result?.costUsd ?? 1, fold(dayEvents).result?.costUsd ?? 1].every((cost) => cost < 0.01)).toBe(true);
    });

    it("녹화에서 모델이 넣은 값은 지금의 Effect Schema 를 지난다. 걷은 팀 채널 · 공간(team:, 2026-11-20)을 가리킨 값만 이제 꼴에서 막힌다", () =>
    {
        const walked = (call: Called): boolean => isRecord(call.input) && [call.input.space, call.input.channel].some((value) => typeof value === "string" && value.startsWith("team:"));

        for (const call of callsOf([...copyEvents, ...dayEvents, ...researchEvents]).filter((each) => each.name.startsWith("mcp__os__") && !WITHDRAWN_TOOLS.has(each.name)))
        {
            const tool = SYSTEM_TOOLS.find((candidate) => sdkToolName(candidate.name) === call.name);

            expect(tool === undefined ? false : Result.isSuccess(Schema.decodeUnknownResult(tool.input)(call.input))).toBe(!walked(call));
        }
    });

    it("녹화의 SDK 메시지를 다시 옮기면 녹화에 적힌 이벤트가 그대로 나온다", () =>
    {
        for (const recording of [recordings.copy, recordings.day])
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

    it("재생으로 같은 말을 남기면 카피의 스레드가 coordinator_send 의 처리기를 다시 호출해 지금의 팀장의 채널 세션을 열고, 그 세션이 이 녹화를 찾아 thread_open · thread_send 를 다시 낸다", async () =>
    {
        vi.stubEnv("KERNEL_HOMES", join(scratch, "homes"));
        vi.stubEnv("KERNEL_WORKSPACES", join(scratch, "workspaces"));

        const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
        const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";
        const lead = await deploy("팀장");
        const copy = await deploy("카피");
        const research = await deploy("리서처");
        // ⚠ 뜰 때는 팀 채널이었다. 팀을 걷어(2026-11-20) 같은 구성의 프로젝트 채널에서 재생한다. 재생은 말로 녹화를 찾으므로 채널의 종류와 상관없다
        const scope = { kind: "project", projectId: await ledProjectInLedger(config, "마케팅", { coordinator: lead, invitees: [copy, research] }) } as const;

        const posted = await postToChannel(scope, { text: `@카피 ${recordings.copy.header.prompt}` }, config);
        const copySession = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const replayed = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

        await vi.waitFor(() => expect(replayed(copySession).some((event) => event.kind === "session.finished")).toBe(true));

        const info = await channelInfo(scope, config);
        const day = info === undefined ? undefined : await channelSession(info, config);
        // ⚠ 카피의 턴이 끝나면 그 알림으로 채널 세션이 한 번 더 실행된다. 여기서는 카피가 전한 말로 연 첫 턴만 본다
        const firstTurn = (): ReadonlyArray<SessionEvent> =>
        {
            const events = replayed(day?.id ?? "");
            const end = events.findIndex((event) => event.kind === "session.finished");

            return end < 0 ? events : events.slice(0, end + 1);
        };

        await vi.waitFor(() => expect(replayed(day?.id ?? "").some((event) => event.kind === "session.finished")).toBe(true));
        vi.unstubAllEnvs();

        expect(day).toMatchObject({ instanceId: lead, header: { channel: { key: `project:${scope.projectId}` } } });
        expect(firstTurn()[0]).toMatchObject({ kind: "user.said", text: send?.input.text, relay: { via: "coordinator.send", from: { instanceId: copy, name: "카피" }, threadId: posted.kind === "posted" ? posted.id : "", hops: 1 } });
        expect(firstTurn().filter((event) => event.kind === "tool.called").map((event) => (event.kind === "tool.called" ? event.name : ""))).toEqual(["Bash", "mcp__os__thread_open", "mcp__os__thread_send"]);
        expect(fold(replayed(copySession)).turns.filter((turn) => turn.kind === "notice").map((turn) => (turn.kind === "notice" ? turn.text : ""))).toContain("팀장에게 전했어요");
    });
});
