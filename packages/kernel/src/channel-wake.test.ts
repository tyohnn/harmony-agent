import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig } from "@os-playground/agents";
import { localDay, type ChannelScope } from "@os-playground/collab";
import { type Principal } from "@os-playground/org";
import type { SessionEvent } from "@os-playground/session";

import { COLLEAGUE_USER } from "./auth/seed";
import { channelInfo, readChannelFile } from "./channel-context";
import { channelSession, WAKE_TEXT } from "./channel-session";
import { completeThread, recordThreadTurn } from "./channel-wake";
import { channelFeed, postToChannel, replyInThread } from "./channels";
import { kernelFor, LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { live } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 스레드가 끝났을 때(10c-5). 스레드의 에이전트가 `thread.done` 을 부르거나 사람이 「완료」를 누르면 스레드가 끝나고, 커널이 그날 일지에 한 줄을 쓰고
 * 코디네이터의 채널 세션에 결과와 마지막 답을 곧바로 알린다. 중간 차례는 아무것도 하지 않는다. 재생으로 돌린다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피 · 조사. 코디네이터가 없는 팀: 디자인팀(디자이너).
 */
const REPLIES = [
    { prompt: "가을 카피를 세 줄로 써 줘", result: "카피 세 줄을 drafts/카피.md 에 썼어요.", done: "카피 세 줄을 drafts/카피.md 에 정리했어요" },
    { prompt: "근거도 찾아 줘", result: "어떤 연령대의 근거가 필요한가요?" },
    { prompt: "로고 시안을 그려 줘", result: "시안 둘을 그렸어요.", done: "로고 시안 둘" },
    { prompt: WAKE_TEXT, result: "끝난 스레드를 봤어요." },
];

let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", research: "", designer: "" };
const teams = { marketing: "", design: "" };

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const team = (teamId: string): ChannelScope => ({ kind: "team", teamId });

const eventsOf = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

const settled = async (sessionId: string, turns = 1): Promise<void> =>
{
    await vi.waitFor(() => expect(eventsOf(sessionId).filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length).toBeGreaterThanOrEqual(turns));
};

const runsOf = async (instanceId: string): Promise<ReadonlyArray<{ readonly eventId?: string }>> => config.store.listRuns(config.tenantId, instanceId);

const today = (): string => localDay(new Date(), "Asia/Seoul");

const digestOf = async (teamId: string, day: string = today()): Promise<string> => (await readChannelFile(team(teamId), `.channel/요약/${day}.md`, config))?.content ?? "";

/** 그 팀 채널의 채널 세션에 닿은 알림 */
const notesOf = async (teamId: string): Promise<ReadonlyArray<Extract<SessionEvent, { kind: "channel.noted" }>>> =>
{
    const info = await channelInfo(team(teamId), config);
    const record = info === undefined ? undefined : await channelSession(info, config);

    return eventsOf(record?.id ?? "").filter((event): event is Extract<SessionEvent, { kind: "channel.noted" }> => event.kind === "channel.noted");
};

const staffed = async (name: string, members: ReadonlyArray<string>, lead?: string): Promise<string> =>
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

    return id;
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-channel-wake-", REPLIES);
    config = temp.config;
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.research = await deploy("조사");
    cast.designer = await deploy("디자이너");
    teams.marketing = await staffed("마케팅", [cast.lead, cast.copy, cast.research], cast.lead);
    teams.design = await staffed("디자인", [cast.designer]);
});

afterAll(() => temp.cleanup());

describe("스레드가 끝날 때", () =>
{
    let rootId = "";
    let copySession = "";

    it("thread.done 을 부르면 스레드가 끝남이 되고 팀장의 채널 세션이 결과와 함께 깨어난다. 알림에는 스레드 · 팀원 · 결과 줄 · 마지막 답이 실린다", async () =>
    {
        const posted = await postToChannel(team(teams.marketing), { text: "@카피 가을 카피를 세 줄로 써 줘" }, config);

        rootId = posted.kind === "posted" ? posted.id : "";
        copySession = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        await settled(copySession);
        await vi.waitFor(async () => expect(await notesOf(teams.marketing)).toHaveLength(1));

        const [note] = await notesOf(teams.marketing);
        const info = await channelInfo(team(teams.marketing), config);
        const record = info === undefined ? undefined : await channelSession(info, config);
        const feed = await channelFeed(team(teams.marketing), config);

        expect(await config.store.listThreadClosures(config.tenantId, [rootId])).toMatchObject([{ messageId: rootId, by: { type: "instance", instanceId: cast.copy }, result: "카피 세 줄을 drafts/카피.md 에 정리했어요" }]);
        expect(feed?.posts.find((post) => post.id === rootId)?.done).toMatchObject({ type: "instance", by: "카피", result: "카피 세 줄을 drafts/카피.md 에 정리했어요" });
        expect(note).toMatchObject({ threadId: rootId, title: "가을 카피를 세 줄로 써 줘", agent: "카피", result: "카피 세 줄을 drafts/카피.md 에 정리했어요", reply: "카피 세 줄을 drafts/카피.md 에 썼어요." });
        expect(note?.line).toMatch(new RegExp(`^- \\d\\d:\\d\\d \\[가을 카피를 세 줄로 써 줘\\]\\(/teams/${teams.marketing}\\?thread=${rootId}\\) · 카피$`));
        await settled(record?.id ?? "");
        expect(eventsOf(record?.id ?? "").find((event) => event.kind === "user.said")).toEqual({ kind: "user.said", text: WAKE_TEXT, options: { model: "opus-5.5" } });
        expect(await runsOf(cast.lead)).toEqual([]);
    });

    it("끝나면 그날 일지에 때 · 스레드로 가는 링크를 단 제목 · 끝낸 이 · 결과 한 줄이 서고, 판의 쓴 이는 끝낸 스레드의 세션이다. 스레드 파일(.channel/스레드/)은 쓰지 않는다", async () =>
    {
        const digest = await readChannelFile(team(teams.marketing), `.channel/요약/${today()}.md`, config);
        const files = await config.store.listDriveFiles(config.tenantId, (await config.store.getSpace(config.tenantId, team(teams.marketing)))?.id ?? "");

        expect(digest?.content).toContain(`# ${today()} 채널 일지`);
        expect(digest?.content).toMatch(new RegExp(`\\n- \\d\\d:\\d\\d \\[가을 카피를 세 줄로 써 줘\\]\\(/teams/${teams.marketing}\\?thread=${rootId}\\) · 카피 · 결과: 카피 세 줄을 drafts/카피\\.md 에 정리했어요\\n$`));
        expect(digest?.author).toEqual({ type: "session_actor", sessionId: copySession, instanceId: cast.copy });
        expect(files.map((file) => file.path)).toEqual([`.channel/요약/${today()}.md`]);
    });

    it("중간 차례(사람에게 되묻기)가 끝나도 팀장에게 알리지 않고 일지에도 쓰지 않는다", async () =>
    {
        const replied = await replyInThread(rootId, { text: "@조사 근거도 찾아 줘" }, config);
        const research = replied.kind === "started" ? replied.sessionId : "";

        await settled(research);

        expect(await recordThreadTurn(research, config)).toBeUndefined();
        expect(await notesOf(teams.marketing)).toHaveLength(1);
        expect((await digestOf(teams.marketing)).split("\n").filter((line) => line.startsWith("- "))).toHaveLength(1);
    });

    it("끝난 스레드에 사람이 말을 남기면 다시 열린다", async () =>
    {
        expect(await config.store.listThreadClosures(config.tenantId, [rootId])).toEqual([]);
        expect((await channelFeed(team(teams.marketing), config))?.posts.find((post) => post.id === rootId)?.done).toBeUndefined();
    });

    it("사람이 완료를 누르면 같은 알림이 간다. 끝낸 이는 그 사람이고 결과는 비며, 마지막 답은 그 스레드에 마지막으로 선 에이전트의 답이다", async () =>
    {
        const completed = await completeThread(rootId, config);

        await vi.waitFor(async () => expect(await notesOf(teams.marketing)).toHaveLength(2));

        const note = (await notesOf(teams.marketing)).at(-1);

        expect(completed).toMatchObject({ kind: "completed", record: { closure: { by: { type: "user", userId: LOCAL_USER.id }, result: "" } } });
        expect(note).toMatchObject({ threadId: rootId, agent: "조사", by: "김지수", reply: "어떤 연령대의 근거가 필요한가요?" });
        expect(note).not.toHaveProperty("result");
        expect(await digestOf(teams.marketing)).toContain(`?thread=${rootId}) · 김지수`);
        expect(await completeThread("00000000-0000-4000-8000-000000000000", config)).toEqual({ kind: "missing" });
    });

    it("그 채널의 구성원이 아니면 완료를 누를 수 없다(12b). 공개 채널을 보기만 하는 사람의 완료는 코디네이터를 깨우지 않는다", async () =>
    {
        const colleague: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

        await config.store.ensureMember(config.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

        expect(await completeThread(rootId, kernelFor(config.tenantId, colleague, config))).toEqual({ kind: "not-member" });
        expect(await notesOf(teams.marketing)).toHaveLength(2);
    });

    it("코디네이터가 없는 채널도 끝나면 일지에 한 줄을 쓰고, 알릴 채널 세션이 없어 알리지 않는다", async () =>
    {
        const posted = await postToChannel(team(teams.design), { text: "@디자이너 로고 시안을 그려 줘" }, config);
        const sessionId = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        await settled(sessionId);
        await vi.waitFor(async () => expect(await digestOf(teams.design)).toContain("[로고 시안을 그려 줘]"));

        expect((await recordThreadTurn(sessionId, config))?.noted).toBeUndefined();
    });

    it("코디네이터가 끝낸 스레드는 알리지 않는다. 코디네이터의 옛 스레드 세션(10c-4)에서 끝내도 채널 세션을 깨우지 않는다", async () =>
    {
        const lead = await deploy("옛 팀장");
        const teamId = await staffed("옛", [lead, cast.copy]);
        const posted = await postToChannel(team(teamId), { text: "@옛 팀장 가을 카피를 세 줄로 써 줘" }, config);
        const sessionId = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        await settled(sessionId);
        await setTeamLead(teamId, lead, config);

        const record = await recordThreadTurn(sessionId, config);

        expect(record?.added).toContain("· 옛 팀장 · 결과:");
        expect(record?.noted).toBeUndefined();
        expect(await notesOf(teamId)).toEqual([]);
    });

    it("일지의 날짜는 채널의 시간대로 센다. 하루 끝 정리가 없어 서울의 밤 11시 55분에 끝난 스레드도 그날 일지에 선다", async () =>
    {
        const late = new Date("2026-11-05T14:55:00.000Z");
        const completed = await completeThread(rootId, config, late);

        expect(completed).toMatchObject({ kind: "completed", record: { day: "2026-11-05", digestPath: ".channel/요약/2026-11-05.md", added: expect.stringContaining("- 23:55 [가을 카피를 세 줄로 써 줘]") } });
        expect(await digestOf(teams.marketing, "2026-11-05")).toContain("- 23:55 [가을 카피를 세 줄로 써 줘]");
    });
});
