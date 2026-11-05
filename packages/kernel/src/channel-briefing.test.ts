import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelFeed, postToChannel, replyInThread } from "./channels";
import { channelInfo, openThreadFor } from "./channel-context";
import { LOCAL_USER, type KernelConfig } from "./config";
import { writeDriveFile } from "./drive";
import { createAgent, hire } from "./instances";
import { introduceMembers } from "./introductions";
import { createProject, tellCoordinator } from "./projects";
import { live } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";
import { sendMessage } from "./turns";

/**
 * 스레드 세션의 차례에 붙는 브리핑. 첫 차례에는 채널 · 캔버스 · 요약 · 스레드의 지금까지를, 다음 차례에는 그 뒤 다른 세션에 새로 온
 * 말만 `channel.briefed` 로 남긴다. 재생으로 돌려 사건만 본다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피 · 조사. 사람이 본문에서 @조사 를 부르고, 그 스레드에서 @카피 를 뒤에 부른다.
 */
const ASK = "@조사 가을 캠핑 시장을 조사해 줘";
const REPLIES = [
    { prompt: "가을 캠핑 시장을 조사해 줘", result: "캠핑 인구는 늘고 있고 20대가 많아요." },
    { prompt: "카피도 붙여 줘", result: "카피 세 줄을 썼어요." },
];

let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", research: "" };
let teamId = "";

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const eventsOf = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

/** 그 세션이 `turns` 번째 차례를 끝낼 때까지 기다린다 */
const settled = async (sessionId: string, turns = 1): Promise<ReadonlyArray<SessionEvent>> =>
{
    await vi.waitFor(() => expect(eventsOf(sessionId).filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length).toBeGreaterThanOrEqual(turns));

    return eventsOf(sessionId);
};

const briefings = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<Extract<SessionEvent, { kind: "channel.briefed" }>> =>
    events.flatMap((event) => (event.kind === "channel.briefed" ? [event] : []));

const sessionOf = async (messageId: string, name: string): Promise<string> =>
    (await channelFeed({ kind: "team", teamId }, config))?.posts.find((post) => post.id === messageId)?.threads.find((thread) => thread.name === name)?.sessionId ?? "";

beforeAll(async () =>
{
    temp = tempRoot("kernel-briefing-", REPLIES);
    config = temp.config;

    teamId = (await createTeam("마케팅", config))?.id ?? "";
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.research = await deploy("조사");

    for (const member of [cast.lead, cast.copy, cast.research])
    {
        await addTeamMember(teamId, { type: "instance", instanceId: member }, config);
    }

    await setTeamLead(teamId, cast.lead, config);

    const me = { type: "user_actor", userId: LOCAL_USER.id } as const;

    await writeDriveFile({ kind: "team", teamId }, { path: "캔버스.md", content: "# 가을 캠페인\n목표: 20대 캠퍼" }, me, config);
    await writeDriveFile({ kind: "team", teamId }, { path: ".channel/요약.md", content: "## 진행 중\n- 시장 조사" }, me, config);
});

afterAll(() => temp.cleanup());

describe("스레드 세션의 브리핑", () =>
{
    let rootId = "";
    let research = "";

    it("본문에서 멘션해 연 세션의 첫 차례에는 채널 · 캔버스 · 요약 · 멘션한 처음 말 · 더 꺼내 보는 도구를 담은 브리핑이 사람의 말 바로 뒤에 선다", async () =>
    {
        const posted = await postToChannel({ kind: "team", teamId }, { text: ASK }, config);

        rootId = posted.kind === "posted" ? posted.id : "";
        research = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        const events = await settled(research);
        const [briefing] = briefings(events);

        expect(events.map((event) => event.kind).slice(0, 2)).toEqual(["user.said", "channel.briefed"]);
        expect(events[0]).toMatchObject({ kind: "user.said", text: "가을 캠핑 시장을 조사해 줘" });
        expect(briefing?.mode).toBe("first");
        expect(briefing?.text).toContain(`팀 「마케팅」의 채널이다(team:${teamId})`);
        expect(briefing?.text).toContain("너는 「조사」이고");
        expect(briefing?.text).toContain("목표: 20대 캠퍼");
        expect(briefing?.text).toContain("- 시장 조사");
        expect(briefing?.text).toMatch(/나\(처음 말\): @조사 가을 캠핑 시장을 조사해 줘/);
        expect(briefing?.text).toContain("mcp__os__channel_read");
        expect(briefing?.tokens).toBeGreaterThan(0);
        expect(events.some((event) => event.kind === "session.finished")).toBe(true);
    });

    it("스레드에 둘째로 불린 에이전트도 첫 차례에 앞선 에이전트의 답을 받는다. 자기를 부른 말은 사람의 말 그대로 간다", async () =>
    {
        const replied = await replyInThread(rootId, { text: "@카피 카피도 붙여 줘" }, config);
        const copy = replied.kind === "started" ? replied.sessionId : "";
        const [briefing] = briefings(await settled(copy));

        expect(briefing?.text).toContain("조사: 캠핑 인구는 늘고 있고 20대가 많아요.");
        expect(briefing?.text).toMatch(/나\(처음 말\): @조사 가을 캠핑 시장을 조사해 줘/);
        expect(briefing?.text).not.toContain("카피도 붙여 줘");
        expect(copy).toBe(await sessionOf(rootId, "카피"));
    });

    it("다음 차례에는 지난 차례를 시작한 뒤 그 스레드의 다른 세션에 새로 온 말만 싣고, 새 말이 없으면 브리핑을 붙이지 않는다", async () =>
    {
        await sendMessage(research, { text: "더 자세히 알려 줘" }, config);

        const [, delta] = briefings(await settled(research, 2));

        expect(delta?.mode).toBe("delta");
        expect(delta?.text).toContain("카피: 카피 세 줄을 썼어요.");
        expect(delta?.text).toContain("나(사람): 카피도 붙여 줘");
        expect(delta?.text).not.toContain("캠핑 인구는");

        await sendMessage(research, { text: "고마워" }, config);

        expect(briefings(await settled(research, 3))).toHaveLength(2);
    });

    it("코디네이터가 연 스레드면 위임을 알리고, 처음 말은 코디네이터가 남긴 제목이다", async () =>
    {
        const info = await channelInfo({ kind: "team", teamId }, config);
        const lead = info?.coordinator;
        const copy = info?.roster.find((member) => member.name === "카피");
        const opened = info === undefined || lead === undefined || copy === undefined ? undefined : await openThreadFor(info, lead, copy, { title: "가을 카피 초안", brief: "가을 캠페인 카피를 세 줄로 써 줘" }, config);
        const sessionId = opened?.replied.kind === "started" ? opened.replied.sessionId : "";
        const [briefing] = briefings(await settled(sessionId));

        expect(briefing?.text).toContain("코디네이터(팀장)가 이 스레드를 열어 일을 넘겼다");
        expect(briefing?.text).toMatch(/팀장\(처음 말\): @카피 가을 카피 초안/);
    });

    it("팀장의 소개처럼 코디네이터가 일을 넘기지 않고 쓴 메시지의 스레드에서 사람이 팀원을 부르면 위임으로 읽지 않는다", async () =>
    {
        const introduced = await introduceMembers(teamId, [{ instanceId: cast.lead, text: "안녕하세요, 팀장이에요. 일을 나눠 맡을게요." }], config);
        const rootId = introduced.kind === "introduced" ? introduced.ids[0] ?? "" : "";
        const replied = await replyInThread(rootId, { text: "@카피 카피도 붙여 줘" }, config);
        const [briefing] = briefings(await settled(replied.kind === "started" ? replied.sessionId : ""));

        expect(briefing?.text).not.toContain("## 위임");
        expect(briefing?.text).toMatch(/팀장\(처음 말\): 안녕하세요, 팀장이에요/);
    });

    it("배포 없이 연 세션(코디네이터 v0)과 채널 스레드가 아닌 세션에는 브리핑을 붙이지 않는다", async () =>
    {
        const project = await createProject("팀 없는 프로젝트", config);
        const unstaffed = await postToChannel({ kind: "project", projectId: project.id }, { text: "가을 캠핑 시장을 조사해 줘" }, config);
        const legacy = await tellCoordinator(project.id, { text: "가을 캠핑 시장을 조사해 줘" }, config) ?? "";

        expect(briefings(await settled(unstaffed.kind === "posted" ? unstaffed.sessionId ?? "" : ""))).toEqual([]);
        expect(briefings(await settled(legacy))).toEqual([]);
    });
});
