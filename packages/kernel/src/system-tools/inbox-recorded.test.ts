import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { blankConfig } from "@os-playground/agents";
import { decodeRecording, fold, type Recording, type SessionEvent } from "@os-playground/session";
import { Result, Schema } from "effect";
import { afterAll, describe, expect, it, vi } from "vitest";

import { postToChannel } from "../channels";
import { findRoot, localConfig } from "../config";
import { listInbox } from "../inbox";
import { createAgent, hire } from "../instances";
import { createNormalizer } from "../normalize";
import { forgetSessions, live } from "../registry";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { SYSTEM_TOOLS } from "./index";
import { sdkToolName } from "./registry";
import { MEMORY_TOOLS } from "./memory";
import { RELAY_TOOLS } from "./relay";
import { THREAD_TOOLS } from "./thread";
import { WITHDRAWN_TOOLS } from "../testing/withdrawn";

/**
 * 실물 녹취 `20261105-090646`: 마케팅팀 채널에 사람이 아무도 부르지 않고 「오늘 정한 것과 내가 정해야 할 것을 받은편지함으로 보고해
 * 줘」를 남겼고, 코디네이터인 팀장의 스레드 세션이 채널 브리핑과 함께 그 말을 받아 `inbox_report` 를 한 번 불렀다. 채널 요약에는 결정
 * 하나(메인 카피)와 열린 질문 하나(광고 예산)를 미리 적어 두었다. Haiku 5.5 · 낮음 · 자동으로 한 번 돌려 떴다($0.0039 · 2턴 · 6초).
 *
 * ⚠ 녹취를 다시 뜨면 아래의 도구 호출 차례 · 비용 · 글이 바뀔 수 있다. 그때는 새 녹취를 보고 고친다.
 */
const FILE = "20261105-090646.jsonl";
const PROMPT = "오늘 정한 것과 내가 정해야 할 것을 받은편지함으로 보고해 줘";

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
const report = calls.find((call) => call.name === "mcp__os__inbox_report");

const scratch = mkdtempSync(join(tmpdir(), "kernel-inbox-recorded-"));

afterAll(() =>
{
    forgetSessions();
    rmSync(scratch, { recursive: true, force: true });
});

describe("실물 녹취 · 코디네이터가 받은편지함에 보고한다", () =>
{
    it("첫 말은 사람이 팀 채널에 아무도 부르지 않고 남긴 말이라 코디네이터인 팀장의 스레드 세션이 받았고, 채널 브리핑이 함께 갔다", () =>
    {
        expect(recording.header.prompt).toBe(PROMPT);
        expect(events[0]).toMatchObject({ kind: "user.said", text: PROMPT, options: { model: "haiku-5.5", effort: "low" } });
        expect(events.find((event) => event.kind === "channel.briefed")).toMatchObject({ mode: "first", text: expect.stringContaining("코디네이터: 팀장") });
    });

    it("팀장의 세션에는 os 서버가 붙고, 모델의 도구 목록에 받은편지함 보고를 함께 그때의 시스템 도구가 모두 선다", () =>
    {
        const started = events.find((event) => event.kind === "session.started");
        // ⚠ 녹취를 뜬 때는 말 전하기 도구(`thread.send` · `coordinator.send`, 10c-4) · 스레드 끝내기(`thread.done`, 10c-5) · 메모리 도구(2026-11-06)가 아직
        //    없었다. 그 뒤에 더한 도구는 이 녹취의 목록에 없다
        const then = SYSTEM_TOOLS.filter((tool) => !RELAY_TOOLS.includes(tool) && !THREAD_TOOLS.includes(tool) && !MEMORY_TOOLS.includes(tool)).map((tool) => sdkToolName(tool.name));

        expect(started?.kind === "session.started" ? started.tools.filter((name) => name.startsWith("mcp__os__")).sort() : []).toEqual([...then, ...WITHDRAWN_TOOLS].sort());
    });

    it("모델은 브리핑의 채널 요약만 보고 inbox_report 를 한 번 불러 정한 것과 사람이 정할 것을 담았고, 답에는 그 채널과 스레드가 붙었다", () =>
    {
        const body = typeof report?.input.body === "string" ? report.input.body : "";
        const title = typeof report?.input.title === "string" ? report.input.title : "";

        expect(calls.map((call) => call.name)).toEqual(["mcp__os__inbox_report"]);
        expect(title.length).toBeLessThanOrEqual(80);
        expect(body).toContain("가을엔 텐트 밖으로");
        expect(body).toContain("300만 원");
        expect(report === undefined ? undefined : returned(report.toolUseId)).toMatchObject({ title, channel: expect.stringMatching(/^team:/), thread: expect.any(String) });
    });

    it("자동 방식에서 쓰는 도구인 inbox_report 는 묻지 않고 자동의 분류기가 허용했다", () =>
    {
        const reasons = Object.fromEntries(recording.entries.flatMap((entry) =>
            (isRecord(entry.raw) && Array.isArray(entry.raw.tool_result_meta) ? entry.raw.tool_result_meta : []).flatMap((item: unknown) =>
                (isRecord(item) && typeof item.id === "string" && isRecord(item.permission_decision) ? [[item.id, item.permission_decision.reason_type]] : []))));

        expect(events.some((event) => event.kind === "permission.asked")).toBe(false);
        expect(reasons[report?.toolUseId ?? ""]).toBe("classifier");
        expect(fold(events).result?.costUsd).toBeLessThan(0.01);
    });

    it("녹취에서 모델이 넣은 값은 지금의 Effect Schema 를 지난다", () =>
    {
        for (const call of calls.filter((each) => each.name.startsWith("mcp__os__") && !WITHDRAWN_TOOLS.has(each.name)))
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

    it("재생으로 팀 채널에 같은 말을 남기면 팀장의 채널 세션(10c-5)이 그 말로 이 녹취의 차례를 찾아 inbox_report 를 다시 내고, 처리기를 다시 불러 받은편지함에 팀장이 보낸 보고가 지금의 채널 · 그 말이 선 스레드와 함께 선다", async () =>
    {
        vi.stubEnv("KERNEL_HOMES", join(scratch, "homes"));
        vi.stubEnv("KERNEL_WORKSPACES", join(scratch, "workspaces"));

        const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
        const lead = (await hire((await createAgent(blankConfig("팀장"), config)).id, { name: "팀장" }, config))?.id ?? "";
        const copy = (await hire((await createAgent(blankConfig("카피"), config)).id, { name: "카피" }, config))?.id ?? "";
        const team = await createTeam("마케팅", config);
        const scope = { kind: "team", teamId: team?.id ?? "" } as const;

        await addTeamMember(scope.teamId, { type: "instance", instanceId: lead }, config);
        await addTeamMember(scope.teamId, { type: "instance", instanceId: copy }, config);
        await setTeamLead(scope.teamId, lead, config);

        const posted = await postToChannel(scope, { text: PROMPT }, config);
        const sessionId = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const replayed = (): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

        await vi.waitFor(() => expect(replayed().some((event) => event.kind === "session.finished")).toBe(true));
        vi.unstubAllEnvs();

        expect((await config.store.getSession(config.tenantId, sessionId))?.header.channel).toEqual({ key: `team:${scope.teamId}` });
        expect(replayed().filter((event) => event.kind === "tool.called").map((event) => (event.kind === "tool.called" ? event.name : ""))).toEqual(["mcp__os__inbox_report"]);
        expect(await listInbox(config)).toEqual([
            expect.objectContaining({
                title: report?.input.title,
                body: report?.input.body,
                source: { type: "session_actor", sessionId, instanceId: lead, channel: scope, threadId: posted.kind === "posted" ? posted.id : "" },
            }),
        ]);
    });
});
