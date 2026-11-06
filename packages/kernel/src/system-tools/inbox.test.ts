import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import { type ChannelScope } from "@os-playground/collab";

import type { KernelConfig } from "../config";
import { listInbox } from "../inbox";
import { createAgent, hire } from "../instances";
import { openProject } from "../projects";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { INBOX_TOOLS } from "./inbox";
import type { ToolCaller, ToolOutcome } from "./registry";

/**
 * 받은편지함 보고(`inbox.report`). 결과는 위로 흘러간다: 팀원은 스레드에 답하고, 코디네이터(팀장 · 진행 담당)만 사람에게 보고한다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피. 가을 캠페인은 마케팅팀이 연 프로젝트라 팀장이 진행 담당이다. 영업팀: 영업팀장(코디네이터) ·
 * 카피(팀원으로도 들었다). 바깥 배포는 어느 채널에도 들지 않는다.
 */
let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", sales: "", outsider: "" };
const scopes: { team?: ChannelScope; sales?: ChannelScope; project?: ChannelScope } = {};

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const report = async (input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> =>
{
    const tool = INBOX_TOOLS.find((candidate) => candidate.name === "inbox.report");

    if (tool === undefined)
    {
        throw new Error("도구가 없다: inbox.report");
    }

    return tool.call(input, caller, config);
};

const channelOf = (scope: ChannelScope | undefined): ChannelScope =>
{
    if (scope === undefined)
    {
        throw new Error("채널을 세우지 못했다");
    }

    return scope;
};

/** 채널 본문의 메시지 하나와 그 아래 스레드에서 그 배포가 답하는 세션 하나를 장부에 바로 적는다 */
const threadSession = async (scope: ChannelScope, instanceId: string): Promise<{ readonly messageId: string; readonly sessionId: string }> =>
{
    const messageId = randomUUID();
    const sessionId = randomUUID();

    await config.store.addChannelMessage(config.tenantId, { id: messageId, channel: scope, author: { type: "user", userId: "00000000-0000-4000-8000-000000000101" }, text: "가을 카피 정리해 줘", at: "2026-11-05T05:00:00.000Z" });
    await config.store.createSession({ id: sessionId, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "가을 카피 정리해 줘", model: "m", recordedAt: "2026-11-05T05:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-05T05:00:00.000Z", threadId: messageId, instanceId });

    return { messageId, sessionId };
};

/** 코디네이터의 채널 세션 하나를 장부에 바로 적는다. 머리에 그 채널과 날짜를 적는다 */
/** 코디네이터의 채널 세션(10c-5). `threadId` 를 주면 지금 차례가 사람이 그 스레드에서 남긴 말로 열렸다 */
const channelSessionOf = async (instanceId: string, key: string, threadId?: string): Promise<string> =>
{
    const sessionId = randomUUID();

    await config.store.createSession({ id: sessionId, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "근거 자료가 필요해요", model: "m", recordedAt: "2026-11-05T05:10:00.000Z", sdkVersion: "0", channel: { key } }, createdAt: "2026-11-05T05:10:00.000Z", instanceId });
    await config.store.appendEvent(sessionId, { kind: "event", at: 0, event: { kind: "user.said", text: "근거 자료가 필요해요", ...(threadId === undefined ? {} : { inbound: { threadId, person: { userId: "u1", name: "민지" } } }) } }, "2026-11-05T05:10:00.000Z");

    return sessionId;
};

const latest = async (): Promise<unknown> => (await listInbox(config))[0];

beforeAll(async () =>
{
    temp = tempRoot("kernel-inbox-tools-");
    config = temp.config;

    const team = await createTeam("마케팅", config);
    const sales = await createTeam("영업", config);

    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.sales = await deploy("영업팀장");
    cast.outsider = await deploy("바깥");

    for (const member of [cast.lead, cast.copy])
    {
        await addTeamMember(team?.id ?? "", { type: "instance", instanceId: member }, config);
    }

    for (const member of [cast.sales, cast.lead])
    {
        await addTeamMember(sales?.id ?? "", { type: "instance", instanceId: member }, config);
    }

    await setTeamLead(team?.id ?? "", cast.lead, config);
    await setTeamLead(sales?.id ?? "", cast.sales, config);

    const opened = await openProject({ name: "가을 캠페인", teamIds: [], originTeamId: team?.id ?? "" }, config);

    scopes.team = { kind: "team", teamId: team?.id ?? "" };
    scopes.sales = { kind: "team", teamId: sales?.id ?? "" };
    scopes.project = { kind: "project", projectId: opened.kind === "opened" ? opened.project.id : "" };
});

afterAll(() => temp.cleanup());

describe("받은편지함 보고(코디네이터)", () =>
{
    it("스레드 세션의 코디네이터가 보고하면 받은편지함에 그 배포가 보낸 글로 서고, 그 세션이 선 채널과 스레드가 함께 남는다", async () =>
    {
        const team = channelOf(scopes.team);
        const thread = await threadSession(team, cast.lead);
        const outcome = await report({ title: "  가을 카피를 2번으로 정했어요  ", body: "카피의 세 줄 가운데 2번을 메인으로 올렸어요." }, { sessionId: thread.sessionId, instanceId: cast.lead });

        expect(outcome).toMatchObject({ ok: true, data: { title: "가을 카피를 2번으로 정했어요", channel: `team:${team.kind === "team" ? team.teamId : ""}`, thread: thread.messageId } });
        expect(await latest()).toMatchObject({
            title: "가을 카피를 2번으로 정했어요",
            body: "카피의 세 줄 가운데 2번을 메인으로 올렸어요.",
            source: { type: "session_actor", sessionId: thread.sessionId, instanceId: cast.lead, channel: team, threadId: thread.messageId },
        });
    });

    it("코디네이터의 채널 세션에서 보고하면 그 채널을 싣고, 지금 차례가 사람이 스레드에서 남긴 말로 열렸으면 그 스레드도 싣는다. 알림으로 깨운 차례면 스레드는 싣지 않는다", async () =>
    {
        const project = channelOf(scopes.project);
        const key = `project:${project.kind === "project" ? project.projectId : ""}`;
        const woken = await channelSessionOf(cast.lead, key);
        const asked = await channelSessionOf(cast.lead, key, "m-asked");

        await report({ title: "끝난 스레드를 정리했어요" }, { sessionId: woken, instanceId: cast.lead });
        expect(await latest()).toMatchObject({ source: { sessionId: woken, channel: project } });
        expect(await latest()).not.toHaveProperty("source.threadId");
        await report({ title: "이번 주 할 일이에요" }, { sessionId: asked, instanceId: cast.lead });
        expect(await latest()).toMatchObject({ source: { sessionId: asked, channel: project, threadId: "m-asked" } });
    });

    it("다른 채널의 채널 세션이면 그 채널의 코디네이터가 아니라 거절한다. 하루치 채널 세션(10c-4)도 머리의 채널로 판정한다", async () =>
    {
        const sales = channelOf(scopes.sales);
        const elsewhere = await channelSessionOf(cast.lead, `team:${sales.kind === "team" ? sales.teamId : ""}`);
        const day = randomUUID();

        await config.store.createSession({ id: day, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "근거 자료가 필요해요", model: "m", recordedAt: "2026-11-05T05:10:00.000Z", sdkVersion: "0", channel: { key: `team:${sales.kind === "team" ? sales.teamId : ""}`, day: "2026-11-05" } }, createdAt: "2026-11-05T05:10:00.000Z", instanceId: cast.lead });

        expect(await report({ title: "영업 채널의 일" }, { sessionId: elsewhere, instanceId: cast.lead })).toEqual({ ok: false, message: expect.stringContaining("영업팀장") });
        expect(await report({ title: "영업 채널의 하루" }, { sessionId: day, instanceId: cast.lead })).toEqual({ ok: false, message: expect.stringContaining("영업팀장") });
    });

    it("채널에 서지 않은 세션(사람이 연 세션)의 코디네이터도 보고하고, 그 보고에는 채널 · 스레드가 없다", async () =>
    {
        const sessionId = await sessionInLedger(config, cast.lead);

        expect(await report({ title: "이번 주 진행을 정리했어요" }, { sessionId, instanceId: cast.lead })).toMatchObject({ ok: true, data: { channel: null, thread: null } });
        expect(await latest()).toEqual(expect.objectContaining({ source: { type: "session_actor", sessionId, instanceId: cast.lead } }));
    });

    it("다른 이가 코디네이터인 채널의 스레드에서는 보고하지 않고, 스레드에 답하면 그 채널의 코디네이터가 받는다고 알린다", async () =>
    {
        const before = (await listInbox(config)).length;
        const thread = await threadSession(channelOf(scopes.sales), cast.lead);

        expect(await report({ title: "영업 자료를 봤어요" }, { sessionId: thread.sessionId, instanceId: cast.lead })).toEqual({ ok: false, message: expect.stringContaining("영업팀장") });
        expect(await listInbox(config)).toHaveLength(before);
    });

    it("어느 채널의 코디네이터도 아닌 배포는 보고하지 못한다", async () =>
    {
        const before = (await listInbox(config)).length;

        expect(await report({ title: "몰래 보고" }, { sessionId: await sessionInLedger(config, cast.outsider), instanceId: cast.outsider })).toEqual({ ok: false, message: "받은편지함 보고는 팀장이나 진행 담당만 할 수 있어요. 결과는 스레드에 답해 주세요." });
        expect(await report({ title: "팀원의 보고" }, { sessionId: (await threadSession(channelOf(scopes.team), cast.copy)).sessionId, instanceId: cast.copy })).toEqual({ ok: false, message: expect.stringMatching(/^이 채널의 팀장은 .+ 님이에요\. 결과는 스레드에 답하고, 사람이 알아야 할 것은 coordinator_send 로 팀장에게 전해 주세요\.$/) });
        expect(await listInbox(config)).toHaveLength(before);
    });

    it("제목이 비었거나 80자를 넘거나 본문이 1000자를 넘으면 올리지 않고 지금 길이와 상한을 해요체로 알린다", async () =>
    {
        const caller = { sessionId: await sessionInLedger(config, cast.lead), instanceId: cast.lead };
        const before = (await listInbox(config)).length;

        expect(await report({ title: "   " }, caller)).toEqual({ ok: false, message: "보고의 제목이 비었어요. 사람이 목록에서 읽을 한 줄을 적어 주세요." });
        expect(await report({ title: "가".repeat(81) }, caller)).toEqual({ ok: false, message: "제목이 길어요. 지금 81자이고 80자까지 적을 수 있어요. 한 줄로 줄여 주세요." });
        expect(await report({ title: "길어요", body: "가".repeat(1_001) }, caller)).toEqual({ ok: false, message: expect.stringContaining("본문이 길어요. 지금 1,001자이고 1,000자까지 적을 수 있어요.") });
        expect(await report({ title: 3 }, caller)).toEqual({ ok: false, message: expect.stringContaining("입력이 맞지 않아요") });
        expect(await listInbox(config)).toHaveLength(before);
    });
});

describe("받은편지함 보고의 모양", () =>
{
    it("코디네이터만 받는 쓰기 도구라 묻지 않는 도구에 들지 않고, 재생에서도 처리기를 다시 부른다", () =>
    {
        expect(INBOX_TOOLS.map((tool) => [tool.name, tool.access, tool.readOnly, tool.replays])).toEqual([["inbox.report", "coordinator", false, true]]);
    });
});
