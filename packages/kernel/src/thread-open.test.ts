import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, type ChannelScope } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelInfo } from "./channel-context";
import { channelSession, WAKE_TEXT } from "./channel-session";
import { channelFeed, postToChannel } from "./channels";
import type { KernelConfig } from "./config";
import { whenIdle } from "./idle";
import { createAgent, hire } from "./instances";
import { flushSession, live } from "./registry";
import { threadOpen } from "./system-tools/thread-open";
import { SYSTEM_TOOLS } from "./system-tools/index";
import type { ToolOutcome } from "./system-tools/registry";
import { systemToolNames } from "./system-tools/turn";
import { ledProjectInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";
import { sendMessage } from "./turns";

/**
 * 스레드를 여는 도구는 `thread.open` 하나다(2026-11-11, `docs/decisions/2026-11-11-스레드를-여는-도구는-thread-open-하나이고-맡을-이를-비우면-자기-스레드다.md`).
 * 맡을 이를 비우면 호출한 에이전트 자신의 스레드이고, 채우면 그 구성원 에이전트에게 맡긴다. 코디네이터의 채널 세션에서만 연다(DM 은 2026-11-17 에 걷었다). 녹화를 재생해 턴을 실행한다.
 * 2026-12-09 부터 스레드는 뿌리 메시지 없이 프로젝트에 바로 서는 일하는 세션이고, 도구가 돌려주는 `thread` 는 그 세션의 번호다.
 *
 * 마케팅 프로젝트: 팀장(코디네이터) · 카피.
 */
const REPLIES = [
    { prompt: "안녕", result: "안녕하세요" },
    { prompt: "이번 주 할 일을 정리해 줘", result: "정리했어요." },
    { prompt: "표지 고쳐 줘", result: "고쳤어요", done: "표지를 고쳤어요" },
    { prompt: "조금 더 볼게", result: "보고 있어요" },
    { prompt: "가을 카피를 써 줘", result: "카피를 썼어요." },
    { prompt: WAKE_TEXT, result: "끝난 스레드를 봤어요." },
];

let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "" };
let projectId = "";
const previousSeats = process.env.KERNEL_SEATS;

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const project = (): ChannelScope => ({ kind: "project", projectId });

const eventsOf = async (id: string): Promise<ReadonlyArray<SessionEvent>> =>
    live().get(id)?.events.map((timed) => timed.event) ?? (await config.store.readEvents(id)).map((entry) => entry.event);

const settle = async (...ids: ReadonlyArray<string>): Promise<void> =>
{
    for (const id of ids)
    {
        await whenIdle(id);
        await flushSession(id);
    }
};

const saidIn = async (id: string): Promise<ReadonlyArray<string>> => (await eventsOf(id)).flatMap((event) => (event.kind === "user.said" ? [event.text] : []));

const data = (outcome: ToolOutcome): Readonly<Record<string, unknown>> => (outcome.ok ? outcome.data : {});

/** 그 프로젝트 채널의 코디네이터 채널 세션 */
const leadSession = async (): Promise<string> =>
{
    const info = await channelInfo(project(), config);

    return (info === undefined ? undefined : await channelSession(info, config))?.id ?? "";
};

/** 사람이 멘션 없이 본문에 남겨 팀장의 채널 세션이 받은 턴이 끝나길 기다린다. 그 턴은 사람이 말한 턴이다 */
const humanTurn = async (): Promise<string> =>
{
    await postToChannel(project(), { text: "이번 주 할 일을 정리해 줘" }, config);

    const id = await leadSession();

    await settle(id);

    return id;
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-thread-open-", REPLIES);
    process.env.KERNEL_SEATS = `${temp.root}/seats`;
    config = temp.config;
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    projectId = await ledProjectInLedger(config, "마케팅", { coordinator: cast.lead, invitees: [cast.copy] });
});

afterAll(() =>
{
    temp.cleanup();

    if (previousSeats === undefined)
    {
        delete process.env.KERNEL_SEATS;
    }
    else
    {
        process.env.KERNEL_SEATS = previousSeats;
    }
});

/** 그 프로젝트에서 그 에이전트의 끝나지 않은 자기 스레드(채널 세션이 아닌 일하는 세션)의 수(INV-AGENT-03) */
const openOwn = async (scope: ChannelScope, instanceId: string): Promise<number> =>
    (await config.store.listSessions(config.tenantId, { projectId: scope.projectId, instanceId })).filter((session) => session.header.channel === undefined && session.closure === undefined).length;

describe("채널에서 여는 스레드", () =>
{
    let ownSession = "";

    it("코디네이터가 채널 세션에서 thread.open 을 맡을 이 없이 호출하면 본문에는 아무것도 남지 않고 제목을 단 코디네이터 자신의 스레드가 프로젝트에 선다 — 채널 세션은 바로 다음 메시지를 받는다", async () =>
    {
        const channel = await humanTurn();
        const before = (await config.store.listChannelMessages(config.tenantId, project())).length;
        const outcome = await threadOpen.call({ title: "표지 손보기", brief: "표지 고쳐 줘" }, { sessionId: channel, instanceId: cast.lead }, config);

        ownSession = String(data(outcome).thread ?? "");

        const record = await config.store.getSession(config.tenantId, ownSession);

        expect(outcome).toMatchObject({ ok: true, data: { title: "표지 손보기", thread: ownSession } });
        expect(await config.store.listChannelMessages(config.tenantId, project())).toHaveLength(before);
        expect(record).toMatchObject({ instanceId: cast.lead, projectId, title: "표지 손보기" });
        expect(record).not.toHaveProperty("threadId");
        expect(record?.header.channel).toBeUndefined();
        expect(ownSession).not.toBe(channel);
        expect(live().get(channel)?.turn).toBeUndefined();
        expect(await saidIn(ownSession)).toEqual(["표지 고쳐 줘"]);
    });

    it("코디네이터의 자기 스레드가 thread.done 으로 끝난 턴이 지나면 채널 세션에 그 세션과 결과 · 마지막 답이 알림으로 간다. 채널 세션이 직접 끝낸 스레드는 지금처럼 알리지 않는다", async () =>
    {
        const channel = await leadSession();

        await settle(ownSession);
        await vi.waitFor(async () => expect((await eventsOf(channel)).some((event) => event.kind === "channel.noted")).toBe(true));

        const notes = (await eventsOf(channel)).filter((event) => event.kind === "channel.noted");

        expect(notes).toEqual([expect.objectContaining({ sessionId: ownSession, agent: "팀장", result: "표지를 고쳤어요", reply: "고쳤어요" })]);
        expect((await channelFeed(project(), config))?.sessions.map((line) => line.sessionId)).toContain(ownSession);
        // ⚠ 채널 세션은 스레드를 끝내는 도구를 받지 않는다. 그래서 채널 세션이 연 차례로는 끝남도 알림도 서지 않는다
        expect(await systemToolNames(channel, cast.lead, config)).not.toContain("mcp__os__thread_done");
    });

    it("끝난 자기 스레드에 사람이 이어 말하면 그 스레드가 다시 열려 그 세션이 받는다. 채널 세션으로 가지 않는다", async () =>
    {
        const channel = await leadSession();
        await settle(channel);
        const before = await saidIn(channel);

        expect(await sendMessage(ownSession, { text: "조금 더 볼게" }, config)).not.toBe("missing");
        await settle(ownSession);

        expect((await config.store.getSession(config.tenantId, ownSession))?.closure).toBeUndefined();
        expect(await saidIn(ownSession)).toEqual(["표지 고쳐 줘", "조금 더 볼게"]);
        expect(await saidIn(channel)).toEqual(before);
    });

    it("시스템이 실행한 턴에서는 맡을 이 없는 thread.open 을 거절한다 — 스레드 끝 → 실행하기 → 새 스레드의 고리가 사람 없이 실행되지 않는다", async () =>
    {
        const channel = await leadSession();

        await settle(channel);

        expect((await saidIn(channel)).at(-1)).toBe(WAKE_TEXT);
        expect(await threadOpen.call({ title: "다음 일", brief: "표지 고쳐 줘" }, { sessionId: channel, instanceId: cast.lead }, config)).toMatchObject({ ok: false });
    });

    it("맡을 이를 주면 그 구성원의 스레드가 제목을 달고 프로젝트에 서고, 본문에는 아무것도 남지 않는다", async () =>
    {
        const channel = await leadSession();
        const before = (await config.store.listChannelMessages(config.tenantId, project())).length;
        const outcome = await threadOpen.call({ title: "가을 카피", brief: "가을 카피를 써 줘", member: "카피" }, { sessionId: channel, instanceId: cast.lead }, config);
        const record = await config.store.getSession(config.tenantId, String(data(outcome).thread ?? ""));

        expect(outcome).toMatchObject({ ok: true, data: { member: "카피" } });
        expect(await config.store.listChannelMessages(config.tenantId, project())).toHaveLength(before);
        expect(record).toMatchObject({ instanceId: cast.copy, projectId, title: "가을 카피", header: { prompt: "가을 카피를 써 줘" } });
        expect(record).not.toHaveProperty("threadId");
    });

    it("thread.open 은 코디네이터의 채널 세션에만 준다. 스레드 세션과 구성원의 세션에는 주지 않는다 — 스레드 안에서 스레드를 열지 않는다", async () =>
    {
        const channel = await leadSession();
        const posted = await postToChannel(project(), { text: "@카피 가을 카피를 써 줘" }, config);
        const member = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        await settle(member);

        const granted = async (sessionId: string, instanceId: string): Promise<boolean> => (await systemToolNames(sessionId, instanceId, config)).includes("mcp__os__thread_open");

        expect(await granted(channel, cast.lead)).toBe(true);
        expect(await granted(ownSession, cast.lead)).toBe(false);
        expect(await granted(member, cast.copy)).toBe(false);
    });
});

describe("끝나지 않은 자기 스레드의 상한(2026-11-11)", () =>
{
    const LIMITED = "지금 열어 둔 스레드가 3개예요. 스레드 하나가 끝나면 새로 열 수 있어요. 급한 일은 이 세션에서 바로 해 주세요.";

    /** 새 프로젝트와 그 코디네이터 · 구성원 하나를 세운다. 테스트마다 채널이 따로라 앞선 테스트의 스레드가 세어지지 않는다 */
    const staff = async (name: string): Promise<{ readonly lead: string; readonly scope: ChannelScope }> =>
    {
        const lead = await deploy(`${name}팀장`);
        const member = await deploy(`${name}카피`);
        const id = await ledProjectInLedger(config, name, { coordinator: lead, invitees: [member] });

        return { lead, scope: { kind: "project", projectId: id } };
    };

    /** 사람이 그 채널 본문에 멘션 없이 남겨 코디네이터의 채널 세션이 받은 턴이 끝나길 기다린다 */
    const turnIn = async (scope: ChannelScope): Promise<string> =>
    {
        await postToChannel(scope, { text: "이번 주 할 일을 정리해 줘" }, config);

        const info = await channelInfo(scope, config);
        const id = (info === undefined ? undefined : await channelSession(info, config))?.id ?? "";

        await settle(id);

        return id;
    };

    it("채널에서 코디네이터의 끝나지 않은 자기 스레드가 셋이면 넷째를 거절한다. 구성원에게 맡긴 스레드는 세지 않는다", async () =>
    {
        const { lead, scope } = await staff("영업");
        const channel = await turnIn(scope);
        const caller = { sessionId: channel, instanceId: lead };
        const delegated = await threadOpen.call({ title: "가을 카피", brief: "가을 카피를 써 줘", member: "영업카피" }, caller, config);
        const sessions = [String(data(delegated).thread ?? "")];

        expect(delegated).toMatchObject({ ok: true, data: { member: "영업카피" } });

        for (const title of ["하나", "둘", "셋"])
        {
            const outcome = await threadOpen.call({ title, brief: "조금 더 볼게" }, caller, config);

            expect(outcome).toMatchObject({ ok: true });
            sessions.push(String(data(outcome).thread ?? ""));
        }

        await settle(...sessions);

        const before = (await config.store.listSessions(config.tenantId, { projectId: scope.projectId })).length;

        expect(await openOwn(scope, lead)).toBe(3);
        expect(await threadOpen.call({ title: "넷", brief: "조금 더 볼게" }, caller, config)).toEqual({ ok: false, message: LIMITED });
        expect(await config.store.listSessions(config.tenantId, { projectId: scope.projectId })).toHaveLength(before);

        const more = await threadOpen.call({ title: "겨울 카피", brief: "가을 카피를 써 줘", member: "영업카피" }, caller, config);

        await settle(String(data(more).thread ?? ""));

        expect(more).toMatchObject({ ok: true, data: { member: "영업카피" } });
    });

    it("끝났다가 사람이 이어 말해 다시 열린 자기 스레드는 다시 센다", async () =>
    {
        // thread.done 으로 끝난 스레드는 세지 않다가, 사람이 이어 말해 다시 열리면 센다
        const { lead, scope } = await staff("디자인");
        const channel = await turnIn(scope);
        const caller = { sessionId: channel, instanceId: lead };
        const done = await threadOpen.call({ title: "표지 손보기", brief: "표지 고쳐 줘" }, caller, config);
        const open = await Promise.all(["하나", "둘"].map(async (title) => threadOpen.call({ title, brief: "조금 더 볼게" }, caller, config)));

        await settle(String(data(done).thread ?? ""), ...open.map((outcome) => String(data(outcome).thread ?? "")));
        await vi.waitFor(async () => expect((await saidIn(channel)).at(-1)).toBe(WAKE_TEXT));
        await settle(channel);
        await turnIn(scope);

        expect(await openOwn(scope, lead)).toBe(2);
        expect(await sendMessage(String(data(done).thread ?? ""), { text: "조금 더 볼게" }, config)).not.toBe("missing");
        await settle(String(data(done).thread ?? ""));
        expect(await openOwn(scope, lead)).toBe(3);
        expect(await threadOpen.call({ title: "셋", brief: "조금 더 볼게" }, caller, config)).toEqual({ ok: false, message: LIMITED });
    });
});

describe("시스템 도구의 목록", () =>
{
    it("dm.thread 라는 도구는 없다. 시스템 도구의 목록에 스레드를 여는 도구는 thread.open 하나다", () =>
    {
        const names = SYSTEM_TOOLS.map((tool) => tool.name);

        expect(names).not.toContain("dm.thread");
        expect(names.filter((name) => name.includes("thread"))).toEqual(["thread.open", "thread.send", "thread.done"]);
    });
});
