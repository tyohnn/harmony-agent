import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, type ChannelScope } from "@os-playground/agents";
import { unattendedTurn, type SessionEvent } from "@os-playground/session";

import { channelInfo } from "./channel-context";
import { channelSession, WAKE_TEXT } from "./channel-session";
import { completeThread } from "./channel-wake";
import { postToChannel, replyInThread } from "./channels";
import { systemKernel, type KernelConfig } from "./config";
import { whenIdle } from "./idle";
import { createAgent, hire } from "./instances";
import { wakeSessions } from "./session-wakes";
import { RELAY_TOOLS } from "./system-tools/relay";
import { threadOpen } from "./system-tools/thread-open";
import { tempRoot, type TempRoot } from "./testing/root";
import { startedOf } from "./testing/fixtures";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { runDeployment, tick } from "./wake";

/**
 * 사람이 없는 턴이 되는 길(2026-11-19, 사람의 결정). 그 턴을 시작한 말에 말한 사람이 없으면 사람이 없는 턴이다(도메인의 `unattendedTurn`).
 * 길마다 실제로 말을 보내고, 그 턴을 연 `user.said` 를 판정한다. 실물 턴은 같은 말(`saidOf` 와 같은 칸)로 배포된 에이전트 · 조직의 「늘 묻기」를
 * 허용으로 싣는다(`turn-real.ts`, 그 효과는 `unattended-tools.test.ts` 가 잰다). 턴은 재생으로 실행한다.
 *
 * 마케팅팀: 팀장(코디네이터) · 카피. 아침 정리: 초기 메시지가 있는 배포된 에이전트.
 */
const COPY = "가을 카피를 세 줄로 써 줘";
const ASK = "근거 자료가 더 필요해요";
const SEND = "근거는 조사 결과를 보고 써 주세요";
const MORNING = "오늘 할 일을 정리해 줘";
const AGAIN = "다시 봐 줘";
const PLAN = "가을 캠페인 준비해 줘";
const BRIEF_AWAY = "지난 캠페인 카피를 정리해 줘";
const BRIEF_ASKED = "가을 캠페인 카피 초안을 써 줘";

let temp: TempRoot;
let config: KernelConfig;
let schedule: KernelConfig;
const cast = { lead: "", copy: "", morning: "" };
let marketing: ChannelScope = { kind: "team", teamId: "" };

const deploy = async (name: string, initialMessage?: string): Promise<string> =>
    (await hire((await createAgent(blankConfig(name), config)).id, { name, ...(initialMessage === undefined ? {} : { initialMessage }) }, config))?.id ?? "";

/** 그 세션의 `user.said` 를 DB 에서 읽는다 */
const saidIn = async (sessionId: string): Promise<ReadonlyArray<Extract<SessionEvent, { kind: "user.said" }>>> =>
    (await config.store.readEvents(sessionId)).flatMap((line) => (line.kind === "event" && line.event.kind === "user.said" ? [line.event] : []));

/** 그 세션에서 그 말로 시작한 턴이 사람이 없는 턴인가 */
const unattended = async (sessionId: string, text: string): Promise<boolean | undefined> =>
{
    await whenIdle(sessionId);

    const said = (await saidIn(sessionId)).find((event) => event.text === text);

    return said === undefined ? undefined : unattendedTurn(said);
};

const coordinatorSession = async (): Promise<string> =>
{
    const info = await channelInfo(marketing, config);

    return (info === undefined ? undefined : await channelSession(info, config))?.id ?? "";
};

const tool = (name: string) => RELAY_TOOLS.find((candidate) => candidate.name === name);

beforeAll(async () =>
{
    temp = tempRoot("kernel-unattended-turns-", [
        { prompt: COPY, result: "카피 세 줄을 썼어요." },
        { prompt: ASK, result: "조사에게 물어볼게요." },
        { prompt: WAKE_TEXT, result: "끝난 스레드를 봤어요." },
        { prompt: MORNING, result: "정리했어요." },
        { prompt: PLAN, result: "카피에게 맡길게요." },
        { prompt: BRIEF_AWAY, result: "정리했어요." },
        { prompt: BRIEF_ASKED, result: "초안을 썼어요." },
    ]);
    config = temp.config;
    schedule = systemKernel(config.tenantId, "schedule", config);
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.morning = await deploy("아침 정리", MORNING);

    const team = (await createTeam("마케팅", config))?.id ?? "";

    await addTeamMember(team, { type: "instance", instanceId: cast.lead }, config);
    await addTeamMember(team, { type: "instance", instanceId: cast.copy }, config);
    await setTeamLead(team, cast.lead, config);
    marketing = { kind: "team", teamId: team };
});

afterAll(() => temp.cleanup());

describe("사람이 없는 턴이 되는 길", () =>
{
    let rootId = "";
    let copySession = "";

    it("사람이 채널에 남긴 말 · 스레드에 답한 말로 시작한 턴은 사람이 있는 턴이다", async () =>
    {
        const posted = await postToChannel(marketing, { text: `@카피 ${COPY}` }, config);

        rootId = posted.kind === "posted" ? posted.id : "";
        copySession = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        expect(await unattended(copySession, COPY)).toBe(false);

        const replied = await replyInThread(rootId, { text: `@카피 ${ASK}` }, config);

        expect(await unattended(replied.kind === "continued" || replied.kind === "started" ? replied.sessionId : "", ASK)).toBe(false);
    });

    it("에이전트가 전한 말(coordinator.send · thread.send)로 시작한 턴은 사람이 없는 턴이다 — 사람이 시작한 턴에서 전했어도", async () =>
    {
        const toLead = await tool("coordinator.send")?.call({ text: ASK }, { sessionId: copySession, instanceId: cast.copy }, config);
        const lead = await coordinatorSession();

        expect(toLead?.ok).toBe(true);
        expect(await unattended(lead, ASK)).toBe(true);

        const toCopy = await tool("thread.send")?.call({ channel: `team:${marketing.kind === "team" ? marketing.teamId : ""}`, thread: rootId, member: "카피", text: SEND }, { sessionId: lead, instanceId: cast.lead }, config);

        expect(toCopy?.ok).toBe(true);
        expect(await unattended(copySession, SEND)).toBe(true);
    });

    it("스레드 끝 알림으로 코디네이터의 채널 세션을 실행한 턴은 사람이 없는 턴이다 — 사람이 「완료하기」를 눌렀어도", async () =>
    {
        const lead = await coordinatorSession();

        await whenIdle(lead);
        expect(await completeThread(rootId, config)).toMatchObject({ kind: "completed" });
        await vi.waitFor(async () => expect((await saidIn(lead)).some((event) => event.wake === true)).toBe(true));
        expect(await unattended(lead, WAKE_TEXT)).toBe(true);
    });

    it("사람이 없는 턴의 코디네이터가 thread.open 으로 맡긴 스레드의 첫 턴은 사람이 없는 턴이다", async () =>
    {
        const lead = await coordinatorSession();

        await whenIdle(lead);
        expect((await saidIn(lead)).at(-1)?.wake).toBe(true);

        const opened = await threadOpen.call({ title: "지난 카피", brief: BRIEF_AWAY, member: "카피" }, { sessionId: lead, instanceId: cast.lead }, config);
        const session = opened.ok ? String(opened.data.sessionId) : "";

        expect(await unattended(session, BRIEF_AWAY)).toBe(true);
        expect((await saidIn(session)).find((event) => event.text === BRIEF_AWAY)?.relay?.onBehalfOf).toBeUndefined();
    });

    it("사람이 코디네이터에게 부탁한 턴에서 thread.open 으로 맡긴 스레드의 첫 턴은 그 사람이 있는 턴이다 — 말은 코디네이터가 전한 말 그대로다", async () =>
    {
        const lead = await coordinatorSession();

        await postToChannel(marketing, { text: PLAN }, config);
        await whenIdle(lead);
        expect(unattendedTurn((await saidIn(lead)).at(-1) ?? {})).toBe(false);

        const opened = await threadOpen.call({ title: "가을 카피", brief: BRIEF_ASKED, member: "카피" }, { sessionId: lead, instanceId: cast.lead }, config);
        const session = opened.ok ? String(opened.data.sessionId) : "";
        const said = (await saidIn(session)).find((event) => event.text === BRIEF_ASKED);

        expect(await unattended(session, BRIEF_ASKED)).toBe(false);
        expect(said?.by).toBeUndefined();
        expect(said?.relay).toMatchObject({ via: "thread.open", from: { instanceId: cast.lead }, onBehalfOf: { userId: config.principal.kind === "person" ? config.principal.userId : "" } });
    });

    it("앱이 청한 재실행 · 세션의 재실행(wake.schedule)으로 시작한 턴은 사람이 없는 턴이다", async () =>
    {
        const now = new Date();
        const at = new Date(now.getTime() - 60_000).toISOString();

        await config.store.scheduleAppWake(config.tenantId, { id: randomUUID(), appId: "todo", appName: "할 일", deploymentId: cast.morning, sessionId: copySession, at, createdAt: at });

        const [run] = await tick(schedule, now);
        const woken = run !== undefined && "sessionId" in run ? run.sessionId : "";

        expect(await unattended(woken, MORNING)).toBe(true);

        await config.store.scheduleSessionWake(config.tenantId, { id: randomUUID(), sessionId: woken, instanceId: cast.morning, prompt: AGAIN, at, createdAt: at });
        expect(await wakeSessions(schedule, now)).toHaveLength(1);
        expect(await unattended(woken, AGAIN)).toBe(true);
    });

    it("「지금 실행」으로 연 턴은 누른 사람이 보낸 말이라 사람이 있는 턴이다", async () =>
    {
        const started = startedOf(await runDeployment(cast.morning, config));

        expect(await unattended(started?.id ?? "", MORNING)).toBe(false);
    });
});
