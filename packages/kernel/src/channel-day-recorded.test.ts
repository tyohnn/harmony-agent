import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { blankConfig, summaryVerdict } from "@os-playground/agents";
import { decodeRecording, fold, type Recording, type SessionEvent } from "@os-playground/session";
import { Result, Schema } from "effect";
import { afterAll, describe, expect, it, vi } from "vitest";

import { channelInfo, writeChannelFile } from "./channel-context";
import { daySessions } from "./channel-session";
import { closeChannelDay, DAILY_TEXT } from "./channel-wake";
import { findRoot, localConfig, LOCAL_USER } from "./config";
import { createAgent, hire } from "./instances";
import { createNormalizer } from "./normalize";
import { forgetSessions, live } from "./registry";
import { SYSTEM_TOOLS } from "./system-tools/index";
import { RELAY_TOOLS } from "./system-tools/relay";
import { sdkToolName } from "./system-tools/registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";

/**
 * 실물 녹취 `20261105-101942`: 콘텐츠팀 채널의 하루가 끝나 커널이 팀장(코디네이터)의 그날 채널 세션을 정리하는 차례로 열었다. 그날 일지에는
 * 에디터의 스레드 셋이 한 줄씩 있었고 요약은 판 1 이었다. 팀장은 일지의 링크에 있는 thread 번호로 channel_read 를 불러 보고(본보기라
 * 그 스레드가 없었다) 요약과 일지를 drive_read 로 다시 읽은 뒤 summary_update 로 판 2 를 썼다. Haiku 5.5 · 낮음 · 자동으로 한 번 돌려
 * 떴다($0.0044 · 8턴 · 19초).
 *
 * 10c-2 의 녹취 `20261105-075601`(스레드가 끝나 깨어난 코디네이터가 요약을 쓴 차례)을 대신한다. 스레드가 끝나도 코디네이터를 깨우지 않게
 * 되어 그 말(`THREAD_FINISHED_TEXT`)로는 더 깨우지 않는다.
 *
 * ⚠ 녹취를 다시 뜨면 아래의 도구 호출 차례 · 비용 · 판 번호가 바뀔 수 있다. 그때는 새 녹취를 보고 고친다.
 */
const FILE = "20261105-101942.jsonl";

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

const scratch = mkdtempSync(join(tmpdir(), "kernel-channel-day-recorded-"));

afterAll(() =>
{
    forgetSessions();
    rmSync(scratch, { recursive: true, force: true });
});

describe("실물 녹취 · 하루 끝에 코디네이터의 채널 세션이 그날 일지를 읽고 요약을 고친다", () =>
{
    it("첫 말은 하루 끝 정리의 지시 그대로이고 첨부가 없다. 재료(채널 · 요약 · 그날 일지)는 채널 세션의 브리핑이 실었다", () =>
    {
        const briefed = events.find((event) => event.kind === "channel.briefed");

        expect(recording.header.prompt).toBe(DAILY_TEXT);
        expect(events[0]).toEqual({ kind: "user.said", text: DAILY_TEXT, options: { model: "haiku-5.5", effort: "low" } });
        expect(briefed).toMatchObject({ mode: "day", text: expect.stringContaining("의 하루가 끝났다") });
        expect(briefed?.kind === "channel.briefed" ? briefed.text : "").toContain("## 그날 일지(.channel/요약/2026-11-05.md)\n- 11:05 [뉴스레터 초안을 써 줘]");
    });

    it("팀장의 세션에는 os 서버가 붙고, 모델의 도구 목록에 그때의 시스템 도구가 모두 선다", () =>
    {
        const started = events.find((event) => event.kind === "session.started");

        expect(started?.kind === "session.started" ? started.tools.filter((name) => name.startsWith("mcp__os__")).sort() : []).toEqual(SYSTEM_TOOLS.map((tool) => sdkToolName(tool.name)).sort());
        expect(RELAY_TOOLS.every((tool) => started?.kind === "session.started" && started.tools.includes(sdkToolName(tool.name)))).toBe(true);
    });

    it("모델은 일지의 링크에 있는 thread 번호로 channel_read 를 불러 보고, 요약을 다시 읽은 뒤 summary_update 로 판 2 를 2천 토큰 안에서 썼다", () =>
    {
        const content = typeof update?.input.content === "string" ? update.input.content : "";

        expect(calls.map((call) => call.name)).toEqual(["mcp__os__channel_read", "mcp__os__drive_read", "Bash", "mcp__os__channel_read", "mcp__os__drive_read", "mcp__os__drive_list", "mcp__os__summary_update"]);
        expect(calls[0]?.input).toMatchObject({ thread: "m-day" });
        expect(update?.input).toMatchObject({ channel: expect.stringMatching(/^team:/), baseVersion: 1 });
        expect(update === undefined ? undefined : returned(update.toolUseId)).toMatchObject({ path: ".channel/요약.md", version: 2 });
        expect(summaryVerdict(content).kind).toBe("fits");
        expect(content).toContain("## 열린 질문");
        expect(content).toContain("발행 요일");
    });

    it("자동 방식에서 쓰는 도구인 summary_update 는 묻지 않고 자동의 분류기가 허용했고, 1센트를 넘지 않았다", () =>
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

    it("재생으로 그날 일지가 있는 채널의 하루를 닫으면 팀장의 그날 채널 세션이 같은 지시로 열려 이 녹취를 찾고 summary_update 호출과 그 결과까지 다시 낸다", async () =>
    {
        vi.stubEnv("KERNEL_HOMES", join(scratch, "homes"));
        vi.stubEnv("KERNEL_WORKSPACES", join(scratch, "workspaces"));

        const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
        const lead = (await hire((await createAgent(blankConfig("콘텐츠 팀장"), config)).id, { name: "콘텐츠 팀장" }, config))?.id ?? "";
        const team = await createTeam("콘텐츠", config);
        const scope = { kind: "team", teamId: team?.id ?? "" } as const;

        await addTeamMember(scope.teamId, { type: "instance", instanceId: lead }, config);
        await setTeamLead(scope.teamId, lead, config);
        await writeChannelFile(scope, { path: ".channel/요약/2026-11-05.md", content: "# 2026-11-05 채널 일지\n\n- 11:05 [뉴스레터 초안을 써 줘](/teams/x?thread=m) · 에디터\n" }, { type: "user_actor", userId: LOCAL_USER.id }, config, new Date());

        const info = await channelInfo(scope, config);
        const closed = info === undefined ? undefined : await closeChannelDay(info, "2026-11-05", config);
        const sessionId = closed?.kind === "ran" ? closed.run.sessionId ?? "" : "";
        const replayed = (): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

        await vi.waitFor(() => expect(replayed().some((event) => event.kind === "session.finished")).toBe(true));
        vi.unstubAllEnvs();

        expect((info === undefined ? [] : await daySessions(info, config)).map((record) => record.id)).toEqual([sessionId]);
        expect(replayed().filter((event) => event.kind === "tool.called").map((event) => (event.kind === "tool.called" ? event.name : ""))).toEqual(calls.map((call) => call.name));
        expect(fold(replayed()).status).toBe("finished");
    });
});
