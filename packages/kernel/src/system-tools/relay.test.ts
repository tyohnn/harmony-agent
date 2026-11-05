import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, type ChannelScope } from "@os-playground/agents";
import type { Relay, SessionEvent } from "@os-playground/session";

import { channelInfo } from "../channel-context";
import { daySessions } from "../channel-session";
import type { KernelConfig } from "../config";
import { listInbox } from "../inbox";
import { createAgent, hire } from "../instances";
import { live } from "../registry";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { CHANNEL_TOOLS } from "./channel";
import type { ToolCaller, ToolOutcome } from "./registry";
import { RELAY_TOOLS } from "./relay";

/**
 * 말을 전하는 시스템 도구(10c-4). 코디네이터는 이미 있는 스레드에 말을 전하고(`thread.send`), 스레드의 에이전트는 코디네이터에게 말을
 * 전한다(`coordinator.send`, 그날 채널 세션에 닿는다). 사람이 끼지 않은 전하기는 사람의 말 하나 뒤에 세 번까지다. 재생으로 돌린다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피 · 조사. 디자인팀: 디자이너(코디네이터 없음).
 */
let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", research: "", designer: "" };
const scopes: { marketing?: ChannelScope; design?: ChannelScope } = {};

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const tool = (name: string) =>
{
    const found = [...RELAY_TOOLS, ...CHANNEL_TOOLS].find((candidate) => candidate.name === name);

    if (found === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return found;
};

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> => tool(name).call(input, caller, config);

const data = (outcome: ToolOutcome): Readonly<Record<string, unknown>> => (outcome.ok ? outcome.data : {});

const scope = (found: ChannelScope | undefined): ChannelScope =>
{
    if (found === undefined)
    {
        throw new Error("채널을 세우지 못했다");
    }

    return found;
};

const keyOf = (channel: ChannelScope): string => (channel.kind === "team" ? `team:${channel.teamId}` : `project:${channel.projectId}`);

const eventsOf = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** 채널 본문의 메시지 하나를 남기고 그 아래 스레드에서 그 배포가 답한 세션 하나를 장부에 적는다. 첫 말에 꼬리표를 주면 전한 말로 시작한 차례다 */
const threadSession = async (channel: ChannelScope, instanceId: string, opening: { readonly text: string; readonly relay?: Relay; readonly options?: { readonly model: string } } = { text: "가을 카피 정리해 줘" }, messageId: string = randomUUID()): Promise<{ readonly messageId: string; readonly sessionId: string }> =>
{
    const sessionId = randomUUID();

    if ((await config.store.getChannelMessage(config.tenantId, messageId)) === undefined)
    {
        await config.store.addChannelMessage(config.tenantId, { id: messageId, channel, author: { type: "user", userId: "00000000-0000-4000-8000-000000000101" }, text: "가을 카피 정리해 줘", at: "2026-11-05T05:00:00.000Z" });
    }

    await config.store.createSession({ id: sessionId, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: opening.text, model: "m", recordedAt: "2026-11-05T05:00:00.000Z", sdkVersion: "0" }, createdAt: new Date().toISOString(), threadId: messageId, instanceId });
    await config.store.appendEvent(sessionId, { kind: "event", at: 0, event: { kind: "user.said", text: opening.text, ...(opening.relay === undefined ? {} : { relay: opening.relay }), ...(opening.options === undefined ? {} : { options: opening.options }) } }, "2026-11-05T05:00:00.000Z");
    await config.store.appendEvent(sessionId, { kind: "event", at: 10, event: { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage, result: "정리했어요." } }, "2026-11-05T05:00:00.000Z");

    return { messageId, sessionId };
};

const relayOf = (hops: number, origin = "o-human#0"): Relay => ({ via: "thread.send", from: { instanceId: cast.lead, name: "팀장" }, sessionId: "s-day", origin, hops });

beforeAll(async () =>
{
    temp = tempRoot("kernel-relay-tools-");
    config = temp.config;
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.research = await deploy("조사");
    cast.designer = await deploy("디자이너");

    const marketing = await createTeam("마케팅", config);
    const design = await createTeam("디자인", config);

    for (const member of [cast.lead, cast.copy, cast.research])
    {
        await addTeamMember(marketing?.id ?? "", { type: "instance", instanceId: member }, config);
    }

    await addTeamMember(design?.id ?? "", { type: "instance", instanceId: cast.designer }, config);
    await setTeamLead(marketing?.id ?? "", cast.lead, config);
    scopes.marketing = { kind: "team", teamId: marketing?.id ?? "" };
    scopes.design = { kind: "team", teamId: design?.id ?? "" };
});

afterAll(() => temp.cleanup());

describe("코디네이터에게 전하기(coordinator.send)", () =>
{
    it("스레드의 에이전트가 보내면 코디네이터의 그날 채널 세션이 열리고, 그 말이 보낸 이 · 보낸 스레드 · 사슬의 꼬리표와 보낸 차례의 고른 것을 달고 선다", async () =>
    {
        const marketing = scope(scopes.marketing);
        const thread = await threadSession(marketing, cast.copy, { text: "가을 카피 정리해 줘", options: { model: "haiku-5.5" } });
        const outcome = await call("coordinator.send", { text: "근거 자료가 필요해요" }, { sessionId: thread.sessionId, instanceId: cast.copy });
        const sessionId = String(data(outcome).sessionId);
        const info = await channelInfo(marketing, config);
        const days = info === undefined ? [] : await daySessions(info, config);

        expect(outcome).toEqual({ ok: true, data: { channel: keyOf(marketing), to: "팀장", sessionId, queued: false, left: 2 } });
        expect(days.map((record) => record.id)).toEqual([sessionId]);
        expect(days[0]?.instanceId).toBe(cast.lead);
        expect(eventsOf(sessionId)[0]).toEqual({
            kind: "user.said",
            text: "근거 자료가 필요해요",
            options: { model: "haiku-5.5" },
            relay: { via: "coordinator.send", from: { instanceId: cast.copy, name: "카피" }, sessionId: thread.sessionId, threadId: thread.messageId, origin: `${thread.sessionId}#0`, hops: 1 },
        });
    });

    it("같은 날 다시 보내면 같은 채널 세션에 이어진다", async () =>
    {
        const marketing = scope(scopes.marketing);
        const thread = await threadSession(marketing, cast.research);
        const outcome = await call("coordinator.send", { text: "출처 둘을 찾았어요" }, { sessionId: thread.sessionId, instanceId: cast.research });
        const info = await channelInfo(marketing, config);

        expect(data(outcome)).toMatchObject({ to: "팀장" });
        expect((info === undefined ? [] : await daySessions(info, config)).map((record) => record.id)).toEqual([data(outcome).sessionId]);
    });

    it("채널 스레드가 아닌 세션 · 코디네이터가 없는 채널 · 코디네이터 자신은 보내지 못하고 고칠 길을 알린다", async () =>
    {
        const design = await threadSession(scope(scopes.design), cast.designer);
        const own = await threadSession(scope(scopes.marketing), cast.lead);

        expect(await call("coordinator.send", { text: "질문" }, { sessionId: await sessionInLedger(config, cast.copy), instanceId: cast.copy })).toEqual({ ok: false, message: "채널 스레드의 에이전트만 팀장이나 진행 담당에게 말을 전할 수 있어요." });
        expect(await call("coordinator.send", { text: "질문" }, { sessionId: design.sessionId, instanceId: cast.designer })).toEqual({ ok: false, message: expect.stringContaining("이 채널에는 팀장이 없어요") });
        expect(await call("coordinator.send", { text: "질문" }, { sessionId: own.sessionId, instanceId: cast.lead })).toEqual({ ok: false, message: "다른 스레드의 에이전트에게 전해 주세요. 자기에게는 말을 전할 수 없어요." });
    });
});

describe("스레드에 전하기(thread.send)", () =>
{
    it("코디네이터가 보내면 그 스레드의 그 에이전트 세션이 그 말로 이어지고, 스레드를 읽으면 코디네이터가 전한 말로 선다", async () =>
    {
        const marketing = scope(scopes.marketing);
        const thread = await threadSession(marketing, cast.research);
        const caller = { sessionId: await sessionInLedger(config, cast.lead), instanceId: cast.lead };
        const outcome = await call("thread.send", { channel: keyOf(marketing), thread: thread.messageId, member: "조사", text: "카피가 근거 자료를 찾고 있어요. 찾은 출처를 이 스레드에 답해 주세요." }, caller);

        expect(outcome).toEqual({ ok: true, data: { channel: keyOf(marketing), thread: thread.messageId, to: "조사", sessionId: thread.sessionId, left: 2 } });
        await vi.waitFor(() => expect(eventsOf(thread.sessionId).find((event) => event.kind === "user.said" && event.relay !== undefined)).toMatchObject({ relay: { via: "thread.send", from: { name: "팀장" }, hops: 1 } }));

        const read = await call("channel.read", { channel: keyOf(marketing), thread: thread.messageId }, caller);
        const lines = Array.isArray(data(read).lines) ? data(read).lines : [];

        expect(lines).toContainEqual(expect.objectContaining({ who: "팀장", role: "relay", text: "카피가 근거 자료를 찾고 있어요. 찾은 출처를 이 스레드에 답해 주세요." }));
    });

    it("member 를 비우면 그 스레드에서 마지막으로 연 다른 에이전트에게 가고, 답하는 다른 에이전트가 없으면 이름을 달라고 한다", async () =>
    {
        const marketing = scope(scopes.marketing);
        const first = await threadSession(marketing, cast.copy);

        await threadSession(marketing, cast.research, undefined, first.messageId);
        await threadSession(marketing, cast.lead, undefined, first.messageId);

        const lonely = await threadSession(marketing, cast.lead);
        const caller = { sessionId: await sessionInLedger(config, cast.lead), instanceId: cast.lead };

        expect(data(await call("thread.send", { channel: keyOf(marketing), thread: first.messageId, text: "정리해 주세요" }, caller))).toMatchObject({ to: "조사" });
        expect(await call("thread.send", { channel: keyOf(marketing), thread: lonely.messageId, text: "정리해 주세요" }, caller)).toEqual({ ok: false, message: expect.stringContaining("받을 구성원의 이름을 알려 주세요") });
    });

    it("코디네이터가 아닌 구성원 · 다른 채널의 스레드 · 자기 자신은 거절한다", async () =>
    {
        const marketing = scope(scopes.marketing);
        const thread = await threadSession(marketing, cast.copy);
        const elsewhere = await threadSession(scope(scopes.design), cast.designer);
        const lead = { sessionId: await sessionInLedger(config, cast.lead), instanceId: cast.lead };

        expect(await call("thread.send", { channel: keyOf(marketing), thread: thread.messageId, text: "정리해 주세요" }, { sessionId: await sessionInLedger(config, cast.copy), instanceId: cast.copy })).toEqual({ ok: false, message: expect.stringContaining("코디네이터만") });
        expect(await call("thread.send", { channel: keyOf(marketing), thread: elsewhere.messageId, text: "정리해 주세요" }, lead)).toEqual({ ok: false, message: expect.stringContaining("스레드를 찾지 못했어요") });
        expect(await call("thread.send", { channel: keyOf(marketing), thread: thread.messageId, member: "팀장", text: "정리해 주세요" }, lead)).toEqual({ ok: false, message: expect.stringContaining("자기에게는") });
    });
});

describe("사람이 끼지 않은 전하기의 상한", () =>
{
    it("사람의 말 하나 뒤에 세 번까지 전하고, 네 번째는 보내지 않고 해요체로 거절하며 받은편지함에 한 번만 알린다", async () =>
    {
        const marketing = scope(scopes.marketing);
        const before = (await listInbox(config)).length;
        const third = await threadSession(marketing, cast.copy, { text: "두 번 건너온 말", relay: relayOf(2, "o-third#0") });
        const fourth = await threadSession(marketing, cast.copy, { text: "세 번 건너온 말", relay: relayOf(3, "o-fourth#0") });

        expect(data(await call("coordinator.send", { text: "이번이 세 번째예요" }, { sessionId: third.sessionId, instanceId: cast.copy }))).toMatchObject({ left: 0 });

        const stopped = await call("coordinator.send", { text: "이번이 네 번째예요" }, { sessionId: fourth.sessionId, instanceId: cast.copy });
        const again = await call("coordinator.send", { text: "다시 보내 볼게요" }, { sessionId: fourth.sessionId, instanceId: cast.copy });
        const inbox = await listInbox(config);

        expect(stopped).toEqual({ ok: false, message: "에이전트끼리는 사람의 말 하나 뒤에 3번까지만 말을 전할 수 있어요. 보내지 않았고 받은편지함에 알렸어요. 지금까지의 결과는 이 대화의 답으로 남겨 주세요." });
        expect(again.ok).toBe(false);
        expect(inbox).toHaveLength(before + 1);
        expect(inbox[0]).toMatchObject({
            title: "에이전트끼리 말 전하기를 멈췄어요",
            body: expect.stringContaining("카피 → 팀장: 이번이 네 번째예요"),
            source: { type: "session_actor", sessionId: fourth.sessionId, instanceId: cast.copy, channel: marketing, threadId: fourth.messageId },
        });
    });

    it("사람이 다시 말해 연 차례는 사슬이 새로 서서 다시 전할 수 있다", async () =>
    {
        const thread = await threadSession(scope(scopes.marketing), cast.copy, { text: "세 번 건너온 말", relay: relayOf(3, "o-fresh#0") });

        await config.store.appendEvent(thread.sessionId, { kind: "event", at: 20, event: { kind: "user.said", text: "사람이 다시 물어요" } }, "2026-11-05T05:01:00.000Z");

        expect(data(await call("coordinator.send", { text: "사람이 다시 물었어요" }, { sessionId: thread.sessionId, instanceId: cast.copy }))).toMatchObject({ left: 2 });
    });

    it("코디네이터가 새 스레드를 여는 위임장(thread.open)도 사슬을 세어, 상한에 닿은 차례에서는 열지 않는다", async () =>
    {
        const marketing = scope(scopes.marketing);
        const relay: Relay = { via: "coordinator.send", from: { instanceId: cast.copy, name: "카피" }, sessionId: "s-copy", origin: "o-open#0", hops: 3 };
        const day = randomUUID();

        await config.store.createSession({ id: day, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "세 번 건너온 말", model: "m", recordedAt: "2026-11-05T05:00:00.000Z", sdkVersion: "0", channel: { key: keyOf(marketing), day: "2026-11-05" } }, createdAt: "2026-11-05T05:00:00.000Z", instanceId: cast.lead });
        await config.store.appendEvent(day, { kind: "event", at: 0, event: { kind: "user.said", text: "세 번 건너온 말", relay } }, "2026-11-05T05:00:00.000Z");

        const before = (await config.store.listChannelMessages(config.tenantId, marketing)).length;
        const outcome = await call("thread.open", { channel: keyOf(marketing), member: "조사", title: "출처 찾기", brief: "출처를 찾아 주세요" }, { sessionId: day, instanceId: cast.lead });

        expect(outcome).toEqual({ ok: false, message: expect.stringContaining("3번까지") });
        expect(await config.store.listChannelMessages(config.tenantId, marketing)).toHaveLength(before);
    });
});

describe("말 전하기 도구의 모양", () =>
{
    it("thread.send 는 코디네이터만, coordinator.send 는 배포의 세션 모두가 받는 쓰기 도구이고, 재생에서는 coordinator.send 만 처리기를 다시 부른다", () =>
    {
        expect(RELAY_TOOLS.map((each) => [each.name, each.access, each.readOnly, each.replays])).toEqual([
            ["thread.send", "coordinator", false, false],
            ["coordinator.send", "deployment", false, true],
        ]);
    });
});
