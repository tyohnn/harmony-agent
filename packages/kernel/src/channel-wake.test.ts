import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, localDay, type ChannelScope } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { readChannelFile, writeChannelFile } from "./channel-context";
import { channelWakeOf, DAILY_TEXT, dailyWakeId, recordThreadTurn, THREAD_FINISHED_TEXT, threadWakeId, tickChannelDays } from "./channel-wake";
import { postToChannel, replyInThread } from "./channels";
import { LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { live } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 채널 요약의 층. 스레드 세션의 차례가 답으로 끝나면 커널이 그날 일지와 스레드 파일을 쓰고 코디네이터를 깨우며, 하루 한 번 그날 일지가
 * 있는 채널의 코디네이터를 깨운다. 재생으로 돌린다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피 · 조사. 코디네이터가 없는 팀: 디자인팀(디자이너).
 */
const REPLIES = [
    { prompt: "가을 카피를 세 줄로 써 줘", result: "카피 세 줄을 drafts/카피.md 에 썼어요." },
    { prompt: "근거도 찾아 줘", result: "20대 캠핑 인구가 늘었어요." },
    { prompt: "로고 시안을 그려 줘", result: "시안 둘을 그렸어요." },
    { prompt: THREAD_FINISHED_TEXT, result: "요약을 고쳤어요." },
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

    it("답으로 끝나면 그날 일지에 받은 일 · 결과 · 스레드 파일의 줄이 더해지고 스레드 파일이 선다. 판의 쓴 이는 그 스레드의 세션이다", async () =>
    {
        const posted = await postToChannel(team(teams.marketing), { text: "@카피 가을 카피를 세 줄로 써 줘" }, config);

        rootId = posted.kind === "posted" ? posted.id : "";
        copySession = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        await settled(copySession);
        await vi.waitFor(async () => expect(await readChannelFile(team(teams.marketing), `.channel/스레드/${today()}-가을-카피를-세-줄로-써-줘.md`, config)).toBeDefined());

        const digest = await readChannelFile(team(teams.marketing), `.channel/요약/${today()}.md`, config);
        const thread = await readChannelFile(team(teams.marketing), `.channel/스레드/${today()}-가을-카피를-세-줄로-써-줘.md`, config);

        expect(digest?.content).toContain(`# ${today()} 채널 일지`);
        expect(digest?.content).toMatch(/## \d\d:\d\d 카피 · 가을 카피를 세 줄로 써 줘\n- 받은 일: 가을 카피를 세 줄로 써 줘\n- 결과: 카피 세 줄을 drafts\/카피\.md 에 썼어요\.\n- 스레드: \.channel\/스레드\//);
        expect(digest?.author).toEqual({ type: "session_actor", sessionId: copySession, instanceId: cast.copy });
        expect(thread?.content).toContain("# 가을 카피를 세 줄로 써 줘");
        expect(thread?.content).toContain("## 처음 말\n\n@카피 가을 카피를 세 줄로 써 줘");
        expect(thread?.content).toMatch(/### \d\d-\d\d \d\d:\d\d 카피\n\n카피 세 줄을 drafts\/카피\.md 에 썼어요\./);
    });

    it("그 채널의 코디네이터를 새 세션으로 깨운다. 웹훅 실행이고 사건 번호는 채널 · 세션 · 차례이며, 첫 말은 늘 같은 지시이고 재료는 thread-finished.json 으로 붙는다", async () =>
    {
        await vi.waitFor(async () => expect(await runsOf(cast.lead)).toHaveLength(1));

        const [run] = await runsOf(cast.lead);
        const session = run?.sessionId ?? "";
        const said = eventsOf(session).find((event) => event.kind === "user.said");
        const attachment = said?.kind === "user.said" ? said.attachments?.[0] : undefined;
        const home = (await config.store.getInstance(config.tenantId, cast.lead))?.home ?? "";
        const body: unknown = JSON.parse(readFileSync(join(home, attachment?.path ?? ""), "utf8"));

        expect(run).toMatchObject({ trigger: "webhook", eventId: `channel/team:${teams.marketing}/thread/${copySession}/0` });
        expect(said).toMatchObject({ kind: "user.said", text: THREAD_FINISHED_TEXT });
        expect(attachment?.name).toBe("thread-finished.json");
        expect(body).toMatchObject({
            channel: `team:${teams.marketing}`,
            name: "마케팅",
            thread: { messageId: rootId, title: "가을 카피를 세 줄로 써 줘", agent: "카피", file: `.channel/스레드/${today()}-가을-카피를-세-줄로-써-줘.md` },
            digest: { path: `.channel/요약/${today()}.md`, added: expect.stringContaining("카피 · 가을 카피를 세 줄로 써 줘") },
            summary: null,
        });
    });

    it("깨어난 코디네이터의 세션은 스레드 세션이 아니라 끝나도 다시 깨우지 않고, 같은 차례를 다시 적어도 한 번만 깨운다", async () =>
    {
        const [run] = await runsOf(cast.lead);

        await settled(run?.sessionId ?? "");

        expect(eventsOf(run?.sessionId ?? "").some((event) => event.kind === "session.finished")).toBe(true);
        expect((await recordThreadTurn(copySession, config))?.woke).toEqual({ kind: "duplicate" });
        expect(await runsOf(cast.lead)).toHaveLength(1);
    });

    it("같은 스레드의 다른 세션이 끝나면 일지에 이어 붙이고 스레드 파일을 고쳐 써, 두 세션의 말이 한 파일에 선다", async () =>
    {
        const replied = await replyInThread(rootId, { text: "@조사 근거도 찾아 줘" }, config);
        const research = replied.kind === "started" ? replied.sessionId : "";

        await settled(research);
        await vi.waitFor(async () => expect(await runsOf(cast.lead)).toHaveLength(2));

        const digest = await readChannelFile(team(teams.marketing), `.channel/요약/${today()}.md`, config);
        const thread = await readChannelFile(team(teams.marketing), `.channel/스레드/${today()}-가을-카피를-세-줄로-써-줘.md`, config);

        expect(digest?.content.indexOf("조사 · 가을 카피를 세 줄로 써 줘")).toBeGreaterThan(digest?.content.indexOf("카피 · 가을 카피를 세 줄로 써 줘") ?? 0);
        expect(thread?.version).toBe(2);
        expect(thread?.content).toContain("나(사람)\n\n근거도 찾아 줘");
        expect(thread?.content).toContain("20대 캠핑 인구가 늘었어요.");
        expect(thread?.content).toContain("카피 세 줄을 drafts/카피.md 에 썼어요.");
    });

    it("답 없이 끝난 차례(녹취가 없어 실패)는 일지에 쓰지 않고 깨우지 않는다", async () =>
    {
        const posted = await postToChannel(team(teams.marketing), { text: "@카피 녹취가 없는 말" }, config);

        await settled(posted.kind === "posted" ? posted.sessionId ?? "" : "");

        expect((await readChannelFile(team(teams.marketing), `.channel/요약/${today()}.md`, config))?.content).not.toContain("녹취가 없는 말");
        expect(await runsOf(cast.lead)).toHaveLength(2);
    });

    it("코디네이터가 없는 채널은 일지와 스레드 파일만 쓰고 아무도 깨우지 않는다", async () =>
    {
        const posted = await postToChannel(team(teams.design), { text: "@디자이너 로고 시안을 그려 줘" }, config);
        const sessionId = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        await settled(sessionId);
        await vi.waitFor(async () => expect(await readChannelFile(team(teams.design), `.channel/요약/${today()}.md`, config)).toBeDefined());

        expect(await readChannelFile(team(teams.design), `.channel/스레드/${today()}-로고-시안을-그려-줘.md`, config)).toBeDefined();
        expect(await recordThreadTurn(sessionId, config)).not.toHaveProperty("woke");
    });
});

describe("하루 끝", () =>
{
    const at = new Date("2026-11-05T18:00:30.000Z");

    it("채널의 설정(.channel/설정.json)이 정한 시각에 그날 일지가 있으면 코디네이터를 깨워 그날 일지와 요약을 daily-digest.json 으로 붙이고, 같은 날은 한 번만 깨운다", async () =>
    {
        const lead = await deploy("저녁 팀장");
        const teamId = await staffed("저녁", [lead], lead);

        await writeChannelFile(team(teamId), { path: ".channel/설정.json", content: JSON.stringify({ daily: { expression: "0 18 * * *", timezone: "UTC" } }) }, me, config, at);
        await writeChannelFile(team(teamId), { path: ".channel/요약/2026-11-05.md", content: "# 2026-11-05 채널 일지\n## 10:00 카피 · 초안" }, me, config, at);

        const woken = (await tickChannelDays(config, at)).filter((each) => each.channel === `team:${teamId}`);
        const [run] = await runsOf(lead);
        const said = eventsOf(run?.sessionId ?? "").find((event) => event.kind === "user.said");

        expect(woken).toMatchObject([{ day: "2026-11-05", result: { kind: "ran" } }]);
        expect(run).toMatchObject({ trigger: "webhook", eventId: `channel/team:${teamId}/daily/2026-11-05` });
        expect(said).toMatchObject({ text: DAILY_TEXT, attachments: [{ name: "daily-digest.json" }] });
        expect((await tickChannelDays(config, new Date("2026-11-05T18:01:00.000Z"))).filter((each) => each.channel === `team:${teamId}`)).toMatchObject([{ result: { kind: "duplicate" } }]);
        expect(await tickChannelDays(config, new Date("2026-11-05T19:00:00.000Z"))).toEqual([]);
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

describe("채널이 깨운 사건의 번호", () =>
{
    it("스레드 · 하루의 사건 번호는 채널이 깨운 사건으로 다시 읽히고, 채널이 깨우지 않은 번호는 읽지 않는다", () =>
    {
        expect(channelWakeOf(threadWakeId("team:t1", "s1", 2))).toEqual({ kind: "thread", channel: "team:t1", sessionId: "s1", turn: 2 });
        expect(channelWakeOf(dailyWakeId("project:p1", "2026-11-05"))).toEqual({ kind: "daily", channel: "project:p1", day: "2026-11-05" });
        expect(["app-schedule/w1", "evt_1", "channel/org/daily/2026-11-05", "channel/team:t1/thread/s1"].map(channelWakeOf)).toEqual([undefined, undefined, undefined, undefined]);
    });
});
