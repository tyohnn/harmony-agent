import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type ChannelScope, type Principal } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { COLLEAGUE_USER } from "./auth/seed";
import { sessionSummary } from "./catalog";
import { channelStanding, joinChannel } from "./channel-access";
import { channelInfo } from "./channel-context";
import { completeThread } from "./channel-wake";
import { sendToChannel } from "./channel-session";
import { channelFeed, postToChannel, replyInThread } from "./channels";
import { kernelFor, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { getProject, openProject } from "./projects";
import { answer, loadSession, subscribe } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tapeReplay, type TapeReplay } from "./testing/tape-replay";
import { sendMessage } from "./turns";

/**
 * 프로젝트를 다루는 사람(2026-11-18). 프로젝트는 만든 사람 하나만 다루고(말 보내기 · 멘션 · 승인 · 댓글), 다른 조직원은 보기만 한다.
 * 규칙은 도메인의 `canControlProject` 이고 여기서는 창구가 부르는 커널의 관문을 잰다.
 *
 * 테이프 `recordings/project-approval` 로 진짜 턴을 실행한다(모델만 테이프가 답한다). 뜬 장면과 같게 「캠페인 팀」(팀 코디네이터 팀장, 팀원 리서처)으로
 * 「가을 캠페인」을 열고, 나(소유자)가 만든다. 사람 없이 채널 세션에 전한 말은 팀장이 직접 README 를 고치며 Edit 의 승인을 묻고, 리서처를 멘션한 말은
 * 그 스레드 세션이 같은 승인을 묻는다. 동료(구성원)는 그 프로젝트 채널에 들어와 있다. 들어와도 보기만 한다.
 */
const MENTION = "@리서처 README.md 첫 줄 끝에 마침표를 하나 붙여 줘. 다른 파일은 건드리지 마";

const RELAYED = "다른 팀원에게 맡기지 말고 네가 직접 README.md 맨 끝에 「끝」 한 줄을 더해 줘. 다른 파일은 건드리지 마";

const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let tape: TapeReplay;
let me: KernelConfig;
let colleague: KernelConfig;
type Asked = Extract<SessionEvent, { kind: "permission.asked" }>;

/** 그 세션의 이벤트를 모으고, 기다리는 이벤트가 올 때까지 기다리는 손잡이 */
const watch = async (sessionId: string, config: KernelConfig): Promise<{ readonly events: Array<SessionEvent>; readonly until: (done: (events: ReadonlyArray<SessionEvent>) => boolean) => Promise<void> }> =>
{
    const events: Array<SessionEvent> = [];

    await subscribe(sessionId, 0, (timed) => events.push(timed.event), config);

    return {
        events,
        until: async (done) =>
        {
            for (let tries = 0; tries < 600 && !done(events); tries += 1)
            {
                await new Promise((resolve) => setTimeout(resolve, 50));
            }
        },
    };
};

/** 아직 답하지 않은 승인의 질문 */
const pending = (events: ReadonlyArray<SessionEvent>): Asked | undefined =>
    events.find((each): each is Asked => each.kind === "permission.asked" && !events.some((other) => other.kind === "permission.answered" && other.requestId === each.requestId));

const ended = (events: ReadonlyArray<SessionEvent>): boolean => events.some((each) => each.kind === "session.finished" || each.kind === "session.failed");

const asking = (events: ReadonlyArray<SessionEvent>): boolean => pending(events) !== undefined || ended(events);

/** 만든 사람이 승인하며 그 턴을 끝까지 실행한다 */
const finish = async (sessionId: string): Promise<ReadonlyArray<SessionEvent>> =>
{
    const run = await watch(sessionId, me);

    for (let turns = 0; turns < 10 && !ended(run.events); turns += 1)
    {
        await run.until(asking);

        const asked = pending(run.events);

        if (asked !== undefined)
        {
            await answer(sessionId, asked.requestId, "allow", me);
        }
    }

    return run.events;
};

const myId = (): string => (me.principal.kind === "person" ? me.principal.userId : "");

/**
 * 뜬 장면과 같은 프로젝트를 새로 세운다. 테이프는 채널에 처음 남긴 말의 턴이라, 시험마다 새 프로젝트 채널에서 실행해야 브리핑이 뜬 때와 같다.
 * 동료는 그 채널에 들어와 구성원이 되어도 보기만 한다.
 */
const campaign = async (): Promise<ChannelScope> =>
{
    const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), me)).id, { name }, me))?.id ?? "";
    const lead = await deploy("팀장");
    const researcher = await deploy("리서처");
    const teamId = (await createTeam("캠페인 팀", me))?.id ?? "";

    await addTeamMember(teamId, { type: "instance", instanceId: lead }, me);
    await addTeamMember(teamId, { type: "instance", instanceId: researcher }, me);
    await setTeamLead(teamId, lead, me);

    const opened = await openProject({ name: "가을 캠페인", teamIds: [], originTeamId: teamId }, me);
    const channel: ChannelScope = { kind: "project", projectId: opened.kind === "opened" ? opened.project.id : "" };

    await joinChannel(channel, colleague);

    return channel;
};

beforeAll(async () =>
{
    tape = await tapeReplay("kernel-project-control-");
    me = tape.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);

    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
}, 60_000);

afterAll(async () => tape.close());

describe("프로젝트를 다루는 사람", () =>
{
    it("프로젝트를 만든 사람만 그 프로젝트에 메시지를 보내고 멘션할 수 있고, 다른 조직원이 보내면 거절한다", async () =>
    {
        const channel = await campaign();

        // 다른 조직원: 본문에 남기기 · 멘션 · 스레드에 답하기 · 세션에 이어 말하기를 모두 거절한다
        expect(await postToChannel(channel, { text: "저도 한마디" }, colleague)).toEqual({ kind: "view-only" });
        expect(await postToChannel(channel, { text: MENTION }, colleague)).toEqual({ kind: "view-only" });

        // 만든 사람: 멘션하면 그 메시지 아래 스레드에 받는 이의 세션이 선다
        const posted = await postToChannel(channel, { text: MENTION }, me);
        const rootId = posted.kind === "posted" ? posted.id : "";
        const sessionId = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        expect(posted).toMatchObject({ kind: "posted", route: "mentioned" });
        expect((await finish(sessionId)).find((each) => each.kind === "session.finished")).toMatchObject({ isError: false });

        expect(await replyInThread(rootId, { text: "끼어들기" }, colleague)).toEqual({ kind: "view-only" });
        expect(await completeThread(rootId, colleague)).toEqual({ kind: "view-only" });
        expect(await sendMessage(sessionId, { text: "끼어들기" }, colleague)).toBe("view-only");
        expect((await me.store.listChannelMessages(me.tenantId, channel)).map((message) => message.author)).toEqual([{ type: "user", userId: myId() }]);
    }, 60_000);

    it("프로젝트의 승인(도구 허용 · 앱 동의)은 만든 사람만 누를 수 있다", async () =>
    {
        const channel = await campaign();

        // 사람 없이 시작한 턴(에이전트가 전한 말 · 일정 · 웹훅)도 그 세션을 보는 다른 조직원이 아니라 만든 사람이 승인한다. 테이프의 팀장이 직접 고치며 묻는다
        const info = await channelInfo(channel, me);
        const sent = info === undefined ? undefined : await sendToChannel(info, { text: RELAYED }, me);
        const relayed = sent === undefined || sent.kind === "missing" ? "" : sent.sessionId;
        const quiet = await watch(relayed, colleague);

        await quiet.until(asking);

        const relayedAsk = pending(quiet.events);

        expect(relayedAsk).toMatchObject({ toolName: "Edit" });
        expect(await answer(relayed, relayedAsk?.requestId ?? "", "allow", colleague)).toBe("view-only");
        expect(await answer(relayed, relayedAsk?.requestId ?? "", "allow", me)).toBe("answered");
        await finish(relayed);

        // 만든 사람이 시작한 턴. 테이프의 리서처가 README 를 고치려 Edit 의 승인을 묻는다
        const posted = await postToChannel(channel, { text: MENTION }, me);
        const started = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        const run = await watch(started, colleague);

        await run.until(asking);

        const asked = pending(run.events);

        expect(asked).toMatchObject({ toolName: "Edit" });
        expect(await answer(started, asked?.requestId ?? "", "allow", colleague)).toBe("view-only");
        expect(run.events.some((each) => each.kind === "permission.answered")).toBe(false);
        expect(await answer(started, asked?.requestId ?? "", "allow", me)).toBe("answered");
        expect((await finish(started)).find((each) => each.kind === "session.finished")).toMatchObject({ isError: false });
    }, 120_000);

    it("다른 조직원은 프로젝트의 대화와 결과를 볼 수 있다", async () =>
    {
        const channel = await campaign();

        const posted = await postToChannel(channel, { text: MENTION }, me);
        const sessionId = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        await finish(sessionId);

        // 프로젝트와 채널 본문 · 스레드를 보고, 보기만 한다는 처지를 받는다
        expect(await getProject(channel.kind === "project" ? channel.projectId : "", colleague)).toBeDefined();
        expect(await channelStanding(channel, colleague)).toMatchObject({ member: false });

        const feed = await channelFeed(channel, colleague);

        expect(feed?.posts.find((post) => post.id === (posted.kind === "posted" ? posted.id : ""))?.threads.map((thread) => thread.sessionId)).toEqual([sessionId]);

        // 스레드 세션의 대화와 결과(턴 끝)를 읽는다
        expect(await sessionSummary(sessionId, colleague)).toMatchObject({ id: sessionId, viewOnly: true });
        expect(await sessionSummary(sessionId, me)).not.toHaveProperty("viewOnly");
        expect((await loadSession(sessionId, colleague))?.events.map((timed) => timed.event).find((each) => each.kind === "user.said")).toMatchObject({ text: MENTION.replace("@리서처 ", "") });

        const seen = await watch(sessionId, colleague);

        await seen.until(ended);
        expect(seen.events.find((each) => each.kind === "session.finished")).toMatchObject({ isError: false });
    }, 60_000);
});
