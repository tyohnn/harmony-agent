import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, localDay, type ChannelScope } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelInfo, readChannelFile, writeChannelFile } from "./channel-context";
import { sendToDay } from "./channel-session";
import { DAILY_TEXT, dailyWakeId, recordThreadTurn, tickChannelDays } from "./channel-wake";
import { postToChannel, replyInThread } from "./channels";
import { LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { live } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 채널의 하루(10c-4). 스레드 세션의 차례가 답으로 끝나면 커널이 그날 일지에 한 줄만 쓰고 아무도 깨우지 않으며, 하루가 끝나면 그날 일지가
 * 있는 채널의 코디네이터에게 정리하는 차례를 그날 채널 세션으로 보낸다. 재생으로 돌린다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피 · 조사. 코디네이터가 없는 팀: 디자인팀(디자이너).
 */
const REPLIES = [
    { prompt: "가을 카피를 세 줄로 써 줘", result: "카피 세 줄을 drafts/카피.md 에 썼어요." },
    { prompt: "근거도 찾아 줘", result: "20대 캠핑 인구가 늘었어요." },
    { prompt: "로고 시안을 그려 줘", result: "시안 둘을 그렸어요." },
    { prompt: DAILY_TEXT, result: "요약을 고쳤어요." },
];

let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", research: "", designer: "" };
const teams = { marketing: "", design: "" };
const me = { type: "user_actor", userId: LOCAL_USER.id } as const;

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const team = (teamId: string): ChannelScope => ({ kind: "team", teamId });

const eventsOf = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

const settled = async (sessionId: string, turns = 1): Promise<void> =>
{
    await vi.waitFor(() => expect(eventsOf(sessionId).filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length).toBeGreaterThanOrEqual(turns));
};

const runsOf = async (instanceId: string): Promise<ReadonlyArray<{ readonly eventId?: string; readonly sessionId?: string; readonly trigger: string }>> => config.store.listRuns(config.tenantId, instanceId);

const today = (): string => localDay(new Date(), "Asia/Seoul");

const digestOf = async (teamId: string, day: string = today()): Promise<string> => (await readChannelFile(team(teamId), `.channel/요약/${day}.md`, config))?.content ?? "";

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

describe("스레드의 차례가 끝날 때", () =>
{
    let rootId = "";
    let copySession = "";

    it("답으로 끝나면 그날 일지에 때 · 스레드로 가는 링크를 단 제목 · 에이전트 한 줄이 더해지고, 판의 쓴 이는 그 스레드의 세션이다", async () =>
    {
        const posted = await postToChannel(team(teams.marketing), { text: "@카피 가을 카피를 세 줄로 써 줘" }, config);

        rootId = posted.kind === "posted" ? posted.id : "";
        copySession = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        await settled(copySession);
        await vi.waitFor(async () => expect(await digestOf(teams.marketing)).toContain("카피"));

        const digest = await readChannelFile(team(teams.marketing), `.channel/요약/${today()}.md`, config);

        expect(digest?.content).toContain(`# ${today()} 채널 일지`);
        expect(digest?.content).toMatch(new RegExp(`\\n- \\d\\d:\\d\\d \\[가을 카피를 세 줄로 써 줘\\]\\(/teams/${teams.marketing}\\?thread=${rootId}\\) · 카피\\n$`));
        expect(digest?.author).toEqual({ type: "session_actor", sessionId: copySession, instanceId: cast.copy });
    });

    it("코디네이터를 깨우지 않는다. 실행도 코디네이터의 세션도 서지 않고, 스레드 파일(.channel/스레드/)도 쓰지 않는다", async () =>
    {
        const files = await config.store.listDriveFiles(config.tenantId, (await config.store.getSpace(config.tenantId, team(teams.marketing)))?.id ?? "");

        expect(await runsOf(cast.lead)).toEqual([]);
        expect(await config.store.listSessions(config.tenantId, { instanceId: cast.lead })).toEqual([]);
        expect(files.map((file) => file.path)).toEqual([`.channel/요약/${today()}.md`]);
    });

    it("같은 스레드의 다른 세션이 끝나면 일지에 한 줄을 더 붙인다", async () =>
    {
        const replied = await replyInThread(rootId, { text: "@조사 근거도 찾아 줘" }, config);
        const research = replied.kind === "started" ? replied.sessionId : "";

        await settled(research);
        await vi.waitFor(async () => expect(await digestOf(teams.marketing)).toContain("· 조사"));

        const lines = (await digestOf(teams.marketing)).split("\n").filter((line) => line.startsWith("- "));

        expect(lines.map((line) => line.split(" · ").at(-1))).toEqual(["카피", "조사"]);
        expect(await runsOf(cast.lead)).toEqual([]);
    });

    it("답 없이 끝난 차례(녹취가 없어 실패)는 일지에 쓰지 않는다", async () =>
    {
        const posted = await postToChannel(team(teams.marketing), { text: "@카피 녹취가 없는 말" }, config);

        await settled(posted.kind === "posted" ? posted.sessionId ?? "" : "");

        expect(await digestOf(teams.marketing)).not.toContain("녹취가 없는 말");
    });

    it("코디네이터가 없는 채널도 일지에 한 줄을 쓴다", async () =>
    {
        const posted = await postToChannel(team(teams.design), { text: "@디자이너 로고 시안을 그려 줘" }, config);

        await settled(posted.kind === "posted" ? posted.sessionId ?? "" : "");
        await vi.waitFor(async () => expect(await digestOf(teams.design)).toContain("[로고 시안을 그려 줘]"));
    });

    it("하루 끝 정리가 돈 뒤에 끝난 차례는 다음 날 일지에 선다", async () =>
    {
        const late = new Date("2026-11-05T14:55:00.000Z");
        const record = await recordThreadTurn(copySession, config, late);

        expect(record).toMatchObject({ day: "2026-11-06", digestPath: ".channel/요약/2026-11-06.md", added: expect.stringContaining("- 23:55 [가을 카피를 세 줄로 써 줘]") });
        expect(await digestOf(teams.marketing, "2026-11-06")).toContain("- 23:55 [가을 카피를 세 줄로 써 줘]");
    });
});

describe("하루 끝", () =>
{
    const at = new Date("2026-11-05T18:00:30.000Z");

    it("채널의 설정이 정한 시각에 그날 일지가 있으면 그날 채널 세션을 열어 정리하는 차례를 보낸다. 웹훅 실행이고 사건 번호는 채널 · 날짜이며 같은 날은 한 번만 보낸다", async () =>
    {
        const lead = await deploy("저녁 팀장");
        const teamId = await staffed("저녁", [lead], lead);

        await writeChannelFile(team(teamId), { path: ".channel/설정.json", content: JSON.stringify({ daily: { expression: "0 18 * * *", timezone: "UTC" } }) }, me, config, at);
        await writeChannelFile(team(teamId), { path: ".channel/요약/2026-11-05.md", content: "# 2026-11-05 채널 일지\n- 10:00 [초안](/teams/x?thread=m) · 카피" }, me, config, at);

        const woken = (await tickChannelDays(config, at)).filter((each) => each.channel === `team:${teamId}`);
        const [run] = await runsOf(lead);
        const record = await config.store.getSession(config.tenantId, run?.sessionId ?? "");
        const said = eventsOf(run?.sessionId ?? "").find((event) => event.kind === "user.said");

        expect(woken).toMatchObject([{ day: "2026-11-05", result: { kind: "ran" } }]);
        expect(run).toMatchObject({ trigger: "webhook", eventId: dailyWakeId(`team:${teamId}`, "2026-11-05") });
        expect(record).toMatchObject({ instanceId: lead, title: "저녁 · 11월 5일", header: { channel: { key: `team:${teamId}`, day: "2026-11-05" } } });
        expect(said).toEqual({ kind: "user.said", text: DAILY_TEXT });
        expect((await tickChannelDays(config, new Date("2026-11-05T18:01:00.000Z"))).filter((each) => each.channel === `team:${teamId}`)).toMatchObject([{ result: { kind: "duplicate" } }]);
        expect(await tickChannelDays(config, new Date("2026-11-05T19:00:00.000Z"))).toEqual([]);
    });

    it("그날 채널 세션이 이미 있으면 새로 열지 않고 그 세션에 정리하는 차례를 잇는다", async () =>
    {
        const lead = await deploy("이은 팀장");
        const teamId = await staffed("이음", [lead], lead);
        const info = await channelInfo(team(teamId), config);
        const opened = info === undefined ? undefined : await sendToDay(info, "2026-11-05", { text: "근거도 찾아 줘" }, config);
        const sessionId = opened === undefined || opened.kind === "missing" ? "" : opened.sessionId;

        await settled(sessionId);
        await writeChannelFile(team(teamId), { path: ".channel/설정.json", content: JSON.stringify({ daily: { expression: "0 18 * * *", timezone: "UTC" } }) }, me, config, at);
        await writeChannelFile(team(teamId), { path: ".channel/요약/2026-11-05.md", content: "# 2026-11-05 채널 일지\n- 10:00 [근거](/teams/x?thread=m) · 조사" }, me, config, at);
        await tickChannelDays(config, at);

        const [run] = await runsOf(lead);

        expect(run).toMatchObject({ eventId: dailyWakeId(`team:${teamId}`, "2026-11-05"), sessionId });
        await vi.waitFor(() => expect(eventsOf(sessionId).filter((event) => event.kind === "user.said").map((event) => (event.kind === "user.said" ? event.text : ""))).toEqual(["근거도 찾아 줘", DAILY_TEXT]));
        expect(await config.store.listSessions(config.tenantId, { instanceId: lead })).toHaveLength(1);
    });

    it("설정이 없으면 서울의 밤 11시 50분에 깨운다. 그날 일지가 없는 채널 · 일정을 끈 채널 · 코디네이터가 없는 채널은 깨우지 않는다", async () =>
    {
        const night = new Date("2026-11-05T14:50:10.000Z");
        const seoul = await deploy("서울 팀장");
        const quiet = await deploy("조용한 팀장");
        const off = await deploy("끈 팀장");
        const seoulTeam = await staffed("서울", [seoul], seoul);
        const quietTeam = await staffed("조용", [quiet], quiet);
        const offTeam = await staffed("끔", [off], off);
        const digest = { path: ".channel/요약/2026-11-05.md", content: "# 2026-11-05 채널 일지" };

        await writeChannelFile(team(seoulTeam), digest, me, config, night);
        await writeChannelFile(team(offTeam), digest, me, config, night);
        await writeChannelFile(team(offTeam), { path: ".channel/설정.json", content: JSON.stringify({ daily: null }) }, me, config, night);
        await writeChannelFile(team(teams.design), digest, me, config, night);

        const channels = (await tickChannelDays(config, night)).map((each) => each.channel);

        expect(channels).toContain(`team:${seoulTeam}`);
        expect(channels).not.toContain(`team:${quietTeam}`);
        expect(channels).not.toContain(`team:${offTeam}`);
        expect(channels).not.toContain(`team:${teams.design}`);
    });
});
