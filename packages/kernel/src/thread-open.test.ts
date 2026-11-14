import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, type ChannelScope } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelInfo, openOwnThreads } from "./channel-context";
import { channelSession, WAKE_TEXT } from "./channel-session";
import { channelFeed, postToChannel, replyInThread } from "./channels";
import type { KernelConfig } from "./config";
import { sendToDm } from "./dm";
import { completeDmThread, DM_WAKE_TEXT, dmThreadsOf, openDmThread, openOwnDmThreads } from "./dm-threads";
import { whenIdle } from "./idle";
import { createAgent, hire } from "./instances";
import { flushSession, live } from "./registry";
import { threadOpen } from "./system-tools/thread-open";
import { SYSTEM_TOOLS } from "./system-tools/index";
import type { ToolOutcome } from "./system-tools/registry";
import { systemToolNames } from "./system-tools/turn";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";
import { sendMessage } from "./turns";

/**
 * 스레드를 여는 도구는 `thread.open` 하나다(2026-11-11, `docs/decisions/2026-11-11-스레드를-여는-도구는-thread-open-하나이고-맡을-이를-비우면-자기-스레드다.md`).
 * 맡을 이를 비우면 호출한 에이전트 자신의 스레드이고, 채우면 그 팀원에게 맡긴다. 자리가 DM 인지 채널인지는 호출한 세션이 정한다. 녹화를 재생해 턴을 실행한다.
 *
 * 마케팅팀: 팀장(팀 코디네이터) · 카피. DM: 지수와 비서.
 */
const REPLIES = [
    { prompt: "안녕", result: "안녕하세요" },
    { prompt: "이번 주 할 일을 정리해 줘", result: "정리했어요." },
    { prompt: "표지 고쳐 줘", result: "고쳤어요", done: "표지를 고쳤어요" },
    { prompt: "조금 더 볼게", result: "보고 있어요" },
    { prompt: "가을 카피를 써 줘", result: "카피를 썼어요." },
    { prompt: WAKE_TEXT, result: "끝난 스레드를 봤어요." },
    { prompt: DM_WAKE_TEXT, result: "알렸어요." },
];

let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "" };
let teamId = "";
const previousSeats = process.env.KERNEL_SEATS;

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const team = (): ChannelScope => ({ kind: "team", teamId });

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

/** 그 팀 채널의 코디네이터 채널 세션 */
const leadSession = async (): Promise<string> =>
{
    const info = await channelInfo(team(), config);

    return (info === undefined ? undefined : await channelSession(info, config))?.id ?? "";
};

/** 사람이 멘션 없이 본문에 남겨 팀장의 채널 세션이 받은 턴이 끝나길 기다린다. 그 턴은 사람이 말한 턴이다 */
const humanTurn = async (): Promise<string> =>
{
    await postToChannel(team(), { text: "이번 주 할 일을 정리해 줘" }, config);

    const id = await leadSession();

    await settle(id);

    return id;
};

/** 테스트마다 새 배포를 고용하고 지수의 DM 을 연 뒤 첫 턴이 끝나길 기다린다 */
const openDm = async (): Promise<{ readonly dm: string; readonly deployment: string }> =>
{
    const deployment = await deploy("비서");
    const started = await sendToDm(deployment, { text: "안녕" }, config);
    const dm = typeof started === "object" ? started.id : "";

    await settle(dm);

    return { dm, deployment };
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-thread-open-", REPLIES);
    process.env.KERNEL_SEATS = `${temp.root}/seats`;
    config = temp.config;
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    teamId = (await createTeam("마케팅", config))?.id ?? "";
    await addTeamMember(teamId, { type: "instance", instanceId: cast.lead }, config);
    await addTeamMember(teamId, { type: "instance", instanceId: cast.copy }, config);
    await setTeamLead(teamId, cast.lead, config);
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

describe("DM 에서 여는 스레드", () =>
{
    it("DM 의 에이전트가 thread.open 을 맡을 이 없이 호출하면 같은 배포 · 같은 사람 · 같은 자리의 스레드가 서고 DM 은 그대로다 — dm.thread 가 하던 일이다", async () =>
    {
        const { dm, deployment } = await openDm();
        const outcome = await threadOpen.call({ title: "표지 손보기", brief: "조금 더 볼게" }, { sessionId: dm, instanceId: deployment }, config);
        const id = String(data(outcome).thread ?? "");

        await settle(id);

        const [thread, parent] = await Promise.all([config.store.getSession(config.tenantId, id), config.store.getSession(config.tenantId, dm)]);

        expect(outcome).toEqual({ ok: true, data: { thread: id, title: "표지 손보기" } });
        expect(thread?.instanceId).toBe(deployment);
        expect(thread?.openedBy).toBe(parent?.openedBy);
        expect(thread?.header.seat).toBe(parent?.header.seat);
        expect(thread?.header.dmThread).toEqual({ parent: dm, title: "표지 손보기" });
        expect((await dmThreadsOf(dm, config))?.map((each) => each.id)).toEqual([id]);
        expect(await saidIn(id)).toEqual(["조금 더 볼게"]);
        expect(await saidIn(dm)).toEqual(["안녕"]);
    });

    it("DM 에서 채널 없이 맡을 이만 주면 거절한다 — DM 의 스레드는 그 에이전트 자신의 것이다", async () =>
    {
        const { dm, deployment } = await openDm();
        const outcome = await threadOpen.call({ title: "카피 맡기기", brief: "가을 카피를 써 줘", member: "카피" }, { sessionId: dm, instanceId: deployment }, config);

        expect(outcome).toEqual({ ok: false, message: expect.stringContaining("DM의 스레드는") });
        expect(await dmThreadsOf(dm, config)).toEqual([]);
    });

    it("DM 의 코디네이터가 채널과 맡을 이를 주면 DM 을 연 사람에게 물을 자리이고, 허락한 호출만 그 채널에 「@팀원 제목」을 남기고 맡긴다 — DM 에서 받은 일을 팀에 넘기는 길이다", async () =>
    {
        const started = await sendToDm(cast.lead, { text: "안녕" }, config);
        const dm = typeof started === "object" ? started.id : "";

        await settle(dm);

        const input = { channel: `team:${teamId}`, member: "카피", title: "가을 카피", brief: "가을 카피를 써 줘" };
        const caller = { sessionId: dm, instanceId: cast.lead };

        expect(await threadOpen.widens(input, caller, config)).toMatchObject({ widening: { place: "channel", name: "마케팅" } });
        expect(await threadOpen.call(input, caller, config)).toMatchObject({ ok: false });

        const outcome = await threadOpen.call(input, { ...caller, approved: true }, config);
        const root = await config.store.getChannelMessage(config.tenantId, String(data(outcome).messageId ?? ""));

        expect(outcome).toMatchObject({ ok: true, data: { member: "카피" } });
        expect(root).toMatchObject({ text: "@카피 가을 카피" });
        expect(await dmThreadsOf(dm, config)).toEqual([]);

        await settle(String(data(outcome).sessionId ?? ""));
    });

    it("자기 스레드는 말 전하기의 사슬을 세지 않는다. 스레드의 첫 메시지는 사슬의 0번째다 — 다른 에이전트에게 넘긴 것이 아니다", async () =>
    {
        const { dm, deployment } = await openDm();
        const outcome = await threadOpen.call({ title: "표지 손보기", brief: "표지 고쳐 줘" }, { sessionId: dm, instanceId: deployment }, config);
        const thread = String(data(outcome).thread ?? "");

        await settle(thread);

        const first = (await eventsOf(thread)).find((event) => event.kind === "user.said");

        expect(first).toMatchObject({ relay: { via: "thread.open", hops: 0 } });
    });
});

describe("채널에서 여는 스레드", () =>
{
    let ownRoot = "";
    let ownSession = "";

    it("코디네이터가 채널 세션에서 thread.open 을 맡을 이 없이 호출하면 본문에 제목이 뿌리 메시지로 서고, 그 아래 코디네이터 자신의 스레드 세션이 선다 — 채널 세션은 바로 다음 메시지를 받는다", async () =>
    {
        const channel = await humanTurn();
        const outcome = await threadOpen.call({ title: "표지 손보기", brief: "표지 고쳐 줘" }, { sessionId: channel, instanceId: cast.lead }, config);

        ownRoot = String(data(outcome).messageId ?? "");
        ownSession = String(data(outcome).sessionId ?? "");

        const [root, record] = await Promise.all([config.store.getChannelMessage(config.tenantId, ownRoot), config.store.getSession(config.tenantId, ownSession)]);

        expect(outcome).toMatchObject({ ok: true, data: { title: "표지 손보기" } });
        expect(root).toMatchObject({ author: { type: "instance", instanceId: cast.lead }, text: "표지 손보기" });
        expect(record).toMatchObject({ instanceId: cast.lead, threadId: ownRoot });
        expect(ownSession).not.toBe(channel);
        expect(live().get(channel)?.turn).toBeUndefined();
        expect(await saidIn(ownSession)).toEqual(["표지 고쳐 줘"]);
    });

    it("코디네이터의 자기 스레드가 thread.done 으로 끝난 턴이 지나면 채널 세션에 결과와 마지막 답이 알림으로 간다. 채널 세션이 직접 끝낸 스레드는 지금처럼 알리지 않는다", async () =>
    {
        const channel = await leadSession();

        await settle(ownSession);
        await vi.waitFor(async () => expect((await eventsOf(channel)).some((event) => event.kind === "channel.noted")).toBe(true));

        const notes = (await eventsOf(channel)).filter((event) => event.kind === "channel.noted");

        expect(notes).toEqual([expect.objectContaining({ threadId: ownRoot, agent: "팀장", result: "표지를 고쳤어요", reply: "고쳤어요" })]);
        expect((await channelFeed(team(), config))?.posts.find((post) => post.id === ownRoot)?.threads.map((thread) => thread.sessionId)).toEqual([ownSession]);
        // ⚠ 채널 세션은 스레드를 끝내는 도구를 받지 않는다. 그래서 채널 세션이 연 차례로는 끝남도 알림도 서지 않는다
        expect(await systemToolNames(channel, cast.lead, config)).not.toContain("mcp__os__thread_done");
    });

    it("코디네이터의 자기 스레드에 사람이 답하면 그 스레드 세션이 받는다. 채널 세션으로 가지 않는다", async () =>
    {
        const channel = await leadSession();
        await settle(channel);
        const before = await saidIn(channel);
        const replied = await replyInThread(ownRoot, { text: "조금 더 볼게" }, config);

        await settle(ownSession);

        expect(replied).toEqual({ kind: "continued", sessionId: ownSession });
        expect(await saidIn(ownSession)).toEqual(["표지 고쳐 줘", "조금 더 볼게"]);
        expect(await saidIn(channel)).toEqual(before);
    });

    it("시스템이 실행한 턴에서는 맡을 이 없는 thread.open 을 거절한다. DM 도 채널도 같다 — 스레드 끝 → 실행하기 → 새 스레드의 고리가 사람 없이 실행되지 않는다", async () =>
    {
        const channel = await leadSession();
        const { dm, deployment } = await openDm();
        const opened = await threadOpen.call({ title: "표지 손보기", brief: "표지 고쳐 줘" }, { sessionId: dm, instanceId: deployment }, config);

        await settle(String(data(opened).thread ?? ""), dm);
        await settle(channel);

        expect((await saidIn(channel)).at(-1)).toBe(WAKE_TEXT);
        expect((await saidIn(dm)).at(-1)).toBe(DM_WAKE_TEXT);
        expect(await threadOpen.call({ title: "다음 일", brief: "표지 고쳐 줘" }, { sessionId: channel, instanceId: cast.lead }, config)).toMatchObject({ ok: false });
        expect(await threadOpen.call({ title: "다음 일", brief: "표지 고쳐 줘" }, { sessionId: dm, instanceId: deployment }, config)).toMatchObject({ ok: false });
        expect((await dmThreadsOf(dm, config))?.map((thread) => thread.title)).toEqual(["표지 손보기"]);
    });

    it("맡을 이를 주면 지금처럼 그 팀원의 스레드가 서고 본문에는 「@팀원 제목」이 선다", async () =>
    {
        const channel = await leadSession();
        const outcome = await threadOpen.call({ title: "가을 카피", brief: "가을 카피를 써 줘", member: "카피" }, { sessionId: channel, instanceId: cast.lead }, config);
        const root = await config.store.getChannelMessage(config.tenantId, String(data(outcome).messageId ?? ""));
        const record = await config.store.getSession(config.tenantId, String(data(outcome).sessionId ?? ""));

        expect(outcome).toMatchObject({ ok: true, data: { member: "카피" } });
        expect(root).toMatchObject({ author: { type: "instance", instanceId: cast.lead }, text: "@카피 가을 카피" });
        expect(record).toMatchObject({ instanceId: cast.copy, threadId: root?.id });
    });

    it("thread.open 은 DM 세션과 코디네이터의 채널 세션에만 준다. 스레드 세션과 팀원의 세션에는 주지 않는다 — 스레드 안에서 스레드를 열지 않는다", async () =>
    {
        const channel = await leadSession();
        const { dm, deployment } = await openDm();
        const opened = await threadOpen.call({ title: "표지 손보기", brief: "조금 더 볼게" }, { sessionId: dm, instanceId: deployment }, config);
        const dmThread = String(data(opened).thread ?? "");
        const posted = await postToChannel(team(), { text: "@카피 가을 카피를 써 줘" }, config);
        const member = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        await settle(dmThread, member);

        const granted = async (sessionId: string, instanceId: string): Promise<boolean> => (await systemToolNames(sessionId, instanceId, config)).includes("mcp__os__thread_open");

        expect(await granted(dm, deployment)).toBe(true);
        expect(await granted(channel, cast.lead)).toBe(true);
        expect(await granted(ownSession, cast.lead)).toBe(false);
        expect(await granted(dmThread, deployment)).toBe(false);
        expect(await granted(member, cast.copy)).toBe(false);
    });
});

describe("끝나지 않은 자기 스레드의 상한(2026-11-11)", () =>
{
    const LIMITED = "지금 열어 둔 스레드가 3개예요. 스레드 하나가 끝나면 새로 열 수 있어요. 급한 일은 이 대화에서 바로 해 주세요.";

    /** 새 팀과 그 팀 코디네이터 · 팀원 하나를 세운다. 테스트마다 채널이 따로라 앞선 테스트의 스레드가 세어지지 않는다 */
    const staff = async (name: string): Promise<{ readonly lead: string; readonly scope: ChannelScope }> =>
    {
        const lead = await deploy(`${name}팀장`);
        const member = await deploy(`${name}카피`);
        const id = (await createTeam(name, config))?.id ?? "";

        await addTeamMember(id, { type: "instance", instanceId: lead }, config);
        await addTeamMember(id, { type: "instance", instanceId: member }, config);
        await setTeamLead(id, lead, config);

        return { lead, scope: { kind: "team", teamId: id } };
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

    it("DM 에서 끝나지 않은 자기 스레드가 셋이면 넷째는 열지 않고 해요체로 거절한다. 하나를 끝내면 다시 열린다", async () =>
    {
        const { dm, deployment } = await openDm();
        const caller = { sessionId: dm, instanceId: deployment };
        const threads: Array<string> = [];

        for (const title of ["하나", "둘", "셋"])
        {
            const outcome = await threadOpen.call({ title, brief: "조금 더 볼게" }, caller, config);

            expect(outcome).toMatchObject({ ok: true });
            threads.push(String(data(outcome).thread ?? ""));
        }

        await settle(...threads);

        expect(await threadOpen.call({ title: "넷", brief: "조금 더 볼게" }, caller, config)).toEqual({ ok: false, message: LIMITED });
        expect(await dmThreadsOf(dm, config)).toHaveLength(3);

        expect(await completeDmThread(threads[0] ?? "", config)).toEqual({ kind: "completed" });

        const again = await threadOpen.call({ title: "넷", brief: "조금 더 볼게" }, caller, config);

        await settle(String(data(again).thread ?? ""));

        expect(again).toMatchObject({ ok: true, data: { title: "넷" } });
    });

    it("사람이 제 DM 의 답에서 연 스레드는 에이전트의 상한에 세지 않는다", async () =>
    {
        const { dm, deployment } = await openDm();
        const opened: Array<string> = [];

        for (let count = 0; count < 3; count += 1)
        {
            const started = await openDmThread(dm, { text: "조금 더 볼게" }, config);

            opened.push(started === "missing" ? "" : started.id);
        }

        await settle(...opened);

        const outcome = await threadOpen.call({ title: "표지 손보기", brief: "조금 더 볼게" }, { sessionId: dm, instanceId: deployment }, config);

        await settle(String(data(outcome).thread ?? ""));

        expect(outcome).toMatchObject({ ok: true });
        expect(await dmThreadsOf(dm, config)).toHaveLength(4);
    });

    it("채널에서 코디네이터의 끝나지 않은 자기 스레드가 셋이면 넷째를 거절한다. 팀원에게 맡긴 스레드는 세지 않는다", async () =>
    {
        const { lead, scope } = await staff("영업");
        const channel = await turnIn(scope);
        const caller = { sessionId: channel, instanceId: lead };
        const delegated = await threadOpen.call({ title: "가을 카피", brief: "가을 카피를 써 줘", member: "영업카피" }, caller, config);
        const sessions = [String(data(delegated).sessionId ?? "")];

        expect(delegated).toMatchObject({ ok: true, data: { member: "영업카피" } });

        for (const title of ["하나", "둘", "셋"])
        {
            const outcome = await threadOpen.call({ title, brief: "조금 더 볼게" }, caller, config);

            expect(outcome).toMatchObject({ ok: true });
            sessions.push(String(data(outcome).sessionId ?? ""));
        }

        await settle(...sessions);

        const before = (await config.store.listChannelMessages(config.tenantId, scope)).length;

        expect(await threadOpen.call({ title: "넷", brief: "조금 더 볼게" }, caller, config)).toEqual({ ok: false, message: LIMITED });
        expect(await config.store.listChannelMessages(config.tenantId, scope)).toHaveLength(before);

        const more = await threadOpen.call({ title: "겨울 카피", brief: "가을 카피를 써 줘", member: "영업카피" }, caller, config);

        await settle(String(data(more).sessionId ?? ""));

        expect(more).toMatchObject({ ok: true, data: { member: "영업카피" } });
    });

    it("끝났다가 사람이 답해 다시 열린 자기 스레드는 다시 센다", async () =>
    {
        // 채널: thread.done 으로 끝난 스레드는 세지 않다가, 사람이 답해 다시 열리면 센다
        const { lead, scope } = await staff("디자인");
        const channel = await turnIn(scope);
        const caller = { sessionId: channel, instanceId: lead };
        const done = await threadOpen.call({ title: "표지 손보기", brief: "표지 고쳐 줘" }, caller, config);
        const open = await Promise.all(["하나", "둘"].map(async (title) => threadOpen.call({ title, brief: "조금 더 볼게" }, caller, config)));

        await settle(String(data(done).sessionId ?? ""), ...open.map((outcome) => String(data(outcome).sessionId ?? "")));
        await vi.waitFor(async () => expect((await saidIn(channel)).at(-1)).toBe(WAKE_TEXT));
        await settle(channel);
        await turnIn(scope);

        expect(await openOwnThreads(scope, lead, config)).toBe(2);
        expect(await replyInThread(String(data(done).messageId ?? ""), { text: "조금 더 볼게" }, config)).toMatchObject({ kind: "continued" });
        await settle(String(data(done).sessionId ?? ""));
        expect(await openOwnThreads(scope, lead, config)).toBe(3);
        expect(await threadOpen.call({ title: "셋", brief: "조금 더 볼게" }, caller, config)).toEqual({ ok: false, message: LIMITED });

        // DM: thread.done 으로 끝난 스레드에 사람이 답하면 끝나지 않은 스레드로 다시 센다
        const { dm, deployment } = await openDm();
        const dmCaller = { sessionId: dm, instanceId: deployment };
        const dmDone = String(data(await threadOpen.call({ title: "표지 손보기", brief: "표지 고쳐 줘" }, dmCaller, config)).thread ?? "");
        const dmOpen = await Promise.all(["하나", "둘"].map(async (title) => String(data(await threadOpen.call({ title, brief: "조금 더 볼게" }, dmCaller, config)).thread ?? "")));

        await settle(dmDone, ...dmOpen);
        await vi.waitFor(async () => expect((await saidIn(dm)).at(-1)).toBe(DM_WAKE_TEXT));
        await settle(dm);
        await sendToDm(deployment, { text: "안녕" }, config);
        await settle(dm);

        expect(await openOwnDmThreads(dm, config)).toBe(2);
        expect(await sendMessage(dmDone, { text: "조금 더 볼게" }, config)).toBe("sent");
        await settle(dmDone);
        expect(await openOwnDmThreads(dm, config)).toBe(3);
        expect(await threadOpen.call({ title: "셋", brief: "조금 더 볼게" }, dmCaller, config)).toEqual({ ok: false, message: LIMITED });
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
