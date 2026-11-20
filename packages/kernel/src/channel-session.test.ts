import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, blankEnvironmentDraft, type ChannelScope } from "@os-playground/agents";
import type { Relay, SessionEvent } from "@os-playground/session";

import { audienceOfSession } from "./access";
import { listSessions } from "./catalog";
import { channelInfo, type ChannelInfo } from "./channel-context";
import { channelSession, noteToChannel, sendToChannel, WAKE_TEXT } from "./channel-session";
import { channelFeed } from "./channels";
import { startComputer } from "./computers";
import type { KernelConfig } from "./config";
import { createEnvironment, defaultEnvironmentOf, setDeploymentEnvironment } from "./environments";
import { createAgent, hire } from "./instances";
import { answer, flushSession, live } from "./registry";
import { turnChain } from "./system-tools/relay-chain";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 코디네이터의 채널 세션(10c-5). 채널마다 하나이고 날마다 끊지 않는다. 코디네이터에게 가는 말이 모두 이 세션으로 오고, 스레드가 끝났다는 알림은
 * 곧바로 닿는다. 재생으로 실행한다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피. 디자인팀: 디자이너(코디네이터 없음). 알림팀 · 바쁜팀: 알림을 받는 팀장.
 */
const REPLIES = [
    { prompt: "근거 자료가 필요해요", result: "알겠어요." },
    { prompt: WAKE_TEXT, result: "끝난 스레드를 봤어요." },
];

/** 승인을 기다리며 실행되는 턴의 말. 재생은 승인을 지금 사람에게 묻는다 */
const ASKING = "파일을 고쳐 줘";

const asking = [
    { kind: "header", version: 1, prompt: ASKING, model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0" },
    { kind: "event", at: 1, event: { kind: "user.said", text: ASKING } },
    { kind: "event", at: 2, event: { kind: "tool.called", toolUseId: "t1", name: "Edit", input: { file_path: "README.md" } } },
    { kind: "event", at: 3, event: { kind: "permission.asked", requestId: "r1", toolUseId: "t1", toolName: "Edit", input: { file_path: "README.md" } } },
    { kind: "event", at: 4, event: { kind: "tool.returned", toolUseId: "t1", output: "고쳤어요", isError: false } },
    { kind: "event", at: 5, event: { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.001, durationMs: 4, turns: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, result: "고쳤어요." } },
].map((line) => JSON.stringify(line)).join("\n");

let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", designer: "" };
const channels: { marketing?: ChannelInfo; design?: ChannelInfo } = {};

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const eventsOf = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

const infoOf = (info: ChannelInfo | undefined): ChannelInfo =>
{
    if (info === undefined)
    {
        throw new Error("채널을 세우지 못했다");
    }

    return info;
};

const staffed = async (name: string, members: ReadonlyArray<string>, lead?: string): Promise<ChannelInfo | undefined> =>
{
    const id = (await createTeam(name, config))?.id ?? "";

    for (const member of members)
    {
        await addTeamMember(id, { type: "instance", instanceId: member }, config);
    }

    if (lead !== undefined)
    {
        await setTeamLead(id, lead, config);
    }

    const scope: ChannelScope = { kind: "team", teamId: id };

    return channelInfo(scope, config);
};

const relay = (hops: number): Relay => ({ via: "coordinator.send", from: { instanceId: cast.copy, name: "카피" }, sessionId: "s-copy", threadId: "m1", origin: "s-copy#0", hops });

const note = (title: string) => ({ at: "2026-11-05T05:00:00.000Z", threadId: "m3", title, agent: "카피", line: `- 14:00 [${title}](/teams/t?thread=m3) · 카피`, reply: "썼어요." });

const settled = async (sessionId: string, turns: number): Promise<void> =>
{
    await vi.waitFor(() => expect(eventsOf(sessionId).filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length).toBeGreaterThanOrEqual(turns));
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-channel-session-", REPLIES);
    config = temp.config;
    writeFileSync(join(temp.root, "recordings", "20261105-000099.jsonl"), `${asking}\n`);
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.designer = await deploy("디자이너");
    channels.marketing = await staffed("마케팅", [cast.lead, cast.copy], cast.lead);
    channels.design = await staffed("디자인", [cast.designer]);
});

afterAll(() => temp.cleanup());

describe("코디네이터의 채널 세션", () =>
{
    it("채널 세션이 없으면 코디네이터의 고용한 에이전트로 새로 열고, 머리에 날짜 없이 채널을, 제목에 「채널 이름 · 팀 코디네이터」를 적는다. 스레드가 아니고, 사람이 보내도 연 사람이 없는 시스템의 세션이다. 고용한 에이전트의 세션이라 머리에 그 컴퓨터가 뜬 환경과 설정의 지문도 적는다", async () =>
    {
        const info = infoOf(channels.marketing);
        const sent = await sendToChannel(info, { text: "근거 자료가 필요해요", relay: relay(1) }, config);
        const sessionId = sent.kind === "missing" ? "" : sent.sessionId;
        const record = await config.store.getSession(config.tenantId, sessionId);

        expect(sent.kind).toBe("started");
        expect(config.principal.kind).toBe("person");
        expect(record).toMatchObject({ instanceId: cast.lead, title: "마케팅 · 팀 코디네이터", header: { channel: { key: info.key } } });
        expect(record?.header.channel).not.toHaveProperty("day");
        expect(record?.threadId).toBeUndefined();
        expect(record?.openedBy).toBeUndefined();
        expect(record?.header.computer).toMatchObject({ environmentId: record?.environmentId, spec: expect.stringMatching(/^[0-9a-f]{12}$/) });
        expect(eventsOf(sessionId)[0]).toEqual({ kind: "user.said", text: "근거 자료가 필요해요", relay: relay(1), options: { model: "opus-5.5" } });
    });

    it("다시 보내면 날이 바뀌어도 그 세션을 잇고(실행되는 중이면 대기열), 꼬리표와 남긴 사람은 그 말에 그대로 실린다", async () =>
    {
        const info = infoOf(channels.marketing);
        const first = await channelSession(info, config);
        const inbound = { threadId: "m2", person: { userId: "u1", name: "민지" } };
        const again = await sendToChannel(info, { text: "출처도 붙여 주세요", relay: relay(2) }, config);
        const human = await sendToChannel(info, { text: "근거 자료가 필요해요", inbound }, config);

        expect([again, human].map((each) => (each.kind === "missing" ? "" : each.sessionId))).toEqual([first?.id, first?.id]);
        await vi.waitFor(() => expect(eventsOf(first?.id ?? "").flatMap((event) => (event.kind === "user.said" || event.kind === "user.queued" ? [event.relay?.hops ?? event.inbound?.person?.name] : []))).toEqual(expect.arrayContaining([2, "민지"])));
    });

    it("함께 보내도 채널 세션은 하나다", async () =>
    {
        const info = infoOf(await staffed("동시", [cast.lead], cast.lead));
        const results = await Promise.all([1, 2, 3].map((index) => sendToChannel(info, { text: `동시 ${index}` }, config)));
        const ids = new Set(results.map((result) => (result.kind === "missing" ? "" : result.sessionId)));

        expect(ids.size).toBe(1);
        expect(results.filter((result) => result.kind === "started")).toHaveLength(1);
    });

    it("하루치 채널 세션(10c-4, 머리에 날짜가 있다)은 찾지 않고 그대로 읽힌다. 채널 세션은 날짜 없는 표시로 새로 선다", async () =>
    {
        const info = infoOf(await staffed("지난 하루", [cast.lead], cast.lead));
        const old = randomUUID();

        await config.store.createSession({ id: old, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "근거 자료가 필요해요", model: "m", recordedAt: "2026-11-04T05:00:00.000Z", sdkVersion: "0", channel: { key: info.key, day: "2026-11-04" } }, createdAt: "2026-11-04T05:00:00.000Z", instanceId: cast.lead });

        expect((await config.store.getSession(config.tenantId, old))?.header.channel).toEqual({ key: info.key, day: "2026-11-04" });
        expect(await channelSession(info, config)).toBeUndefined();

        const sent = await sendToChannel(info, { text: "근거 자료가 필요해요" }, config);

        expect(sent.kind).toBe("started");
        expect((await channelSession(info, config))?.id).not.toBe(old);
    });

    it("날짜 없는 채널 세션의 청중은 그 채널이라 그 채널과 공개 채널만 읽는다(12b). 하루치 채널 세션도 같은 채널의 청중이다", async () =>
    {
        const info = infoOf(await staffed("청중", [cast.lead], cast.lead));
        const old = randomUUID();

        await config.store.createSession({ id: old, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "근거 자료가 필요해요", model: "m", recordedAt: "2026-11-04T05:00:00.000Z", sdkVersion: "0", channel: { key: info.key, day: "2026-11-04" } }, createdAt: "2026-11-04T05:00:00.000Z", instanceId: cast.lead });

        const sent = await sendToChannel(info, { text: "근거 자료가 필요해요" }, config);
        const sessionId = sent.kind === "missing" ? "" : sent.sessionId;
        const audience = { kind: "channel", channel: info.scope };

        expect(await audienceOfSession(sessionId, config)).toEqual(audience);
        expect(await audienceOfSession(old, config)).toEqual(audience);
    });

    it("세션 목록의 줄에는 채널 세션의 표시가 실리고, 채널 본문은 그 채널의 채널 세션을 가리킨다. 다른 세션에는 표시가 없다", async () =>
    {
        const info = infoOf(channels.marketing);
        const listed = await listSessions(config, { instanceId: cast.lead });
        const feed = await channelFeed(info.scope, config);

        await Promise.all(listed.map((session) => flushSession(session.id)));

        expect(listed.every((session) => session.channel !== undefined)).toBe(true);
        expect(feed?.channelSession?.sessionId).toBe((await channelSession(info, config))?.id);
        expect((await listSessions(config, { instanceId: cast.copy })).every((session) => session.channel === undefined)).toBe(true);
    });

    it("채널 세션도 고용한 에이전트의 세션이라 코디네이터의 컴퓨터가 실제로 뜬 환경을 적는다. 고용한 에이전트의 환경을 바꿔도 다시 띄우기 전에는 옛 환경을, 새로 띄운 뒤에는 새 환경을 적는다", async () =>
    {
        const before = await channelSession(infoOf(channels.marketing), config);
        const created = await createEnvironment({ ...blankEnvironmentDraft(), name: "마케팅 환경" }, config);
        const environmentId = created.kind === "saved" ? created.environment.id : "";

        await setDeploymentEnvironment(cast.lead, environmentId, config);

        const stale = await sendToChannel(infoOf(await staffed("환경", [cast.lead], cast.lead)), { text: "근거 자료가 필요해요" }, config);
        const unmoved = await config.store.getSession(config.tenantId, stale.kind === "missing" ? "" : stale.sessionId);

        await startComputer(cast.lead, config, { fresh: true });

        const fresh = await sendToChannel(infoOf(await staffed("새 환경", [cast.lead], cast.lead)), { text: "근거 자료가 필요해요" }, config);
        const moved = await config.store.getSession(config.tenantId, fresh.kind === "missing" ? "" : fresh.sessionId);

        expect(before?.environmentId).toBe((await defaultEnvironmentOf(config)).id);
        expect(unmoved?.environmentId).toBe((await defaultEnvironmentOf(config)).id);
        expect(unmoved?.header.computer?.environmentId).toBe(unmoved?.environmentId);
        expect(moved?.environmentId).toBe(environmentId);
        expect(moved?.header.computer?.environmentId).toBe(environmentId);
    });

    it("코디네이터가 없는 채널은 보내지 않고 세션을 열지 않는다", async () =>
    {
        const info = infoOf(channels.design);

        expect(await sendToChannel(info, { text: "근거 자료가 필요해요" }, config)).toEqual({ kind: "missing" });
        expect(await noteToChannel(info, note("로고"), config)).toEqual({ kind: "missing" });
        expect(await channelSession(info, config)).toBeUndefined();
        expect((await channelFeed(info.scope, config))?.channelSession).toBeUndefined();
    });
});

describe("스레드가 끝났다는 알림", () =>
{
    it("채널 세션이 없으면 턴 없이 열어 알림을 덧붙이고, 쉬고 있으니 곧바로 늘 같은 말(WAKE_TEXT)로 실행한다. 그 턴의 브리핑이 알림을 싣는다", async () =>
    {
        const info = infoOf(await staffed("알림", [cast.lead], cast.lead));
        const noted = await noteToChannel(info, note("가을 카피 초안"), config);
        const sessionId = noted.kind === "noted" ? noted.sessionId : "";

        expect(noted).toMatchObject({ kind: "noted", woke: true });
        expect((await config.store.getSession(config.tenantId, sessionId))?.header.computer).toMatchObject({ spec: expect.stringMatching(/^[0-9a-f]{12}$/) });
        await settled(sessionId, 1);

        const events = eventsOf(sessionId);
        const briefed = events.find((event) => event.kind === "channel.briefed");

        expect(events.map((event) => event.kind).slice(0, 2)).toEqual(["channel.noted", "user.said"]);
        expect(events.find((event) => event.kind === "user.said")).toEqual({ kind: "user.said", text: WAKE_TEXT, wake: true, options: { model: "opus-5.5" } });
        expect(briefed?.kind === "channel.briefed" ? briefed.text : "").toContain("- 14:00 [가을 카피 초안](/teams/t?thread=m3) · 카피\n  - 마지막 답: 썼어요.");
    });

    it("채널 세션이 실행되고 있으면 실행하지 않고, 그 턴이 끝난 뒤 그동안 쌓인 알림 둘을 한 차례로 함께 넘긴다", async () =>
    {
        const info = infoOf(await staffed("바쁜", [cast.lead], cast.lead));
        const busy = await sendToChannel(info, { text: ASKING }, config);
        const sessionId = busy.kind === "missing" ? "" : busy.sessionId;

        // ⚠ 첫 턴은 승인을 기다리며 실행된다. 그 턴의 브리핑이 선 뒤에 온 알림은 다음 턴이 받는다
        await vi.waitFor(() => expect(eventsOf(sessionId).some((event) => event.kind === "permission.asked")).toBe(true));

        const first = await noteToChannel(info, note("시장 조사"), config);
        const second = await noteToChannel(info, note("근거 정리"), config);

        expect([first, second].map((each) => (each.kind === "noted" ? each.woke : undefined))).toEqual([false, false]);
        expect(await answer(sessionId, "r1", "allow", config)).toBe("answered");
        await settled(sessionId, 2);

        const said = eventsOf(sessionId).filter((event) => event.kind === "user.said").map((event) => (event.kind === "user.said" ? event.text : ""));
        const briefings = eventsOf(sessionId).flatMap((event) => (event.kind === "channel.briefed" ? [event.text] : []));

        expect(said).toEqual([ASKING, WAKE_TEXT]);
        expect(briefings.at(-1)).toContain("[시장 조사]");
        expect(briefings.at(-1)).toContain("[근거 정리]");
        expect(briefings[0]).not.toContain("## 끝난 스레드");
    });

    it("실행한 턴은 그 세션의 지난 턴과 같은 모델 · 노력 · 권한 방식으로 실행된다. 사람이 채널에 남긴 말의 선택할 것을 알림으로 실행한 턴이 잇는다", async () =>
    {
        const info = infoOf(await staffed("이어 쓰기", [cast.lead], cast.lead));
        const chosen = { model: "sonnet-5", effort: "high", mode: "default" };
        const sent = await sendToChannel(info, { text: "이번 주 할 일을 정리해 줘", options: chosen, inbound: { threadId: "m9", person: { userId: "u-minji", name: "민지" } } }, config);
        const sessionId = sent.kind === "missing" ? "" : sent.sessionId;

        await settled(sessionId, 1);
        await noteToChannel(info, note("시장 조사"), config);
        await settled(sessionId, 2);

        expect(eventsOf(sessionId).filter((event) => event.kind === "user.said").map((event) => (event.kind === "user.said" ? event.options : undefined))).toEqual([chosen, chosen]);
    });

    it("처음 여는 채널 세션은 코디네이터 에이전트의 기본값으로 실행된다", async () =>
    {
        const noted = await noteToChannel(infoOf(await staffed("처음 실행하기", [cast.lead], cast.lead)), note("근거 정리"), config);
        const sessionId = noted.kind === "noted" ? noted.sessionId : "";

        await settled(sessionId, 1);

        expect(eventsOf(sessionId).find((event) => event.kind === "user.said")).toMatchObject({ options: { model: "opus-5.5" } });
    });

    it("스레드 끝으로 실행한 턴은 사슬을 새로 센다. 연 말에 꼬리표가 없어 그 턴에서 처음 선 사슬이고, 팀장이 그 턴에서 세 번까지 전할 수 있다", async () =>
    {
        const info = infoOf(await staffed("사슬", [cast.lead], cast.lead));
        const noted = await noteToChannel(info, { ...note("시장 조사"), reply: "세 번째로 전한 말에 답했어요." }, config);
        const sessionId = noted.kind === "noted" ? noted.sessionId : "";

        await settled(sessionId, 1);

        expect(eventsOf(sessionId).find((event) => event.kind === "user.said")).not.toHaveProperty("relay");
        expect(await turnChain(sessionId, config)).toEqual({ chain: { origin: `${sessionId}#0`, hops: 0 }, options: { model: "opus-5.5" } });
    });
});
