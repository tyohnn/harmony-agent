import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import { type Principal } from "@os-playground/org";

import { COLLEAGUE_USER } from "./auth/seed";
import { listSessions, readSessionFile, sessionFiles, sessionSummary } from "./catalog";
import { channelStanding, joinChannel } from "./channel-access";
import { channelFeed, postToChannel, replyInThread } from "./channels";
import { kernelFor, LOCAL_USER, type KernelConfig } from "./config";
import { listSpace, listSpaces } from "./drive";
import { listInbox, postToInbox, readNotification } from "./inbox";
import { createAgent, hire } from "./instances";
import { createProject, getProject, listProjects, openProject } from "./projects";
import { flushSession, subscribe } from "./registry";
import { addTeamMember, createTeam, getTeam, listTeams } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";
import { interruptSession } from "./turn-controls";
import { startInstanceSession, startSession } from "./turns";
import { widgetGrant } from "./widgets";

/**
 * 조직 안의 채널 접근(12b). 같은 조직의 사람 둘(소유자 「나」와 구성원 「동료」)이 공개 · 비공개 채널과 서로의 DM 을 어떻게 보는지 잰다.
 * 판정은 도메인(`visibility.ts`)이 하고, 여기서는 커널의 목록 · 상세 · 창구가 그 판정을 지나는지를 본다.
 */
const TODAY = "오늘 할 일을 정리해 줘";

const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;
const cast = { open: "", secret: "", copy: "", dm: "", agentDm: "", secretThread: "" };

/** 세션의 차례가 끝날 때까지 기다린다 */
const settle = async (sessionId: string, config: KernelConfig): Promise<void> =>
{
    let finished = false;

    await subscribe(sessionId, 0, (timed) =>
    {
        finished ||= timed.event.kind === "session.finished" || timed.event.kind === "session.failed";
    }, config);

    for (let tries = 0; tries < 200 && !finished; tries += 1)
    {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }

    await flushSession(sessionId);
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-channel-access-", [{ prompt: TODAY, result: "정리했어요." }, { prompt: "나만 보는 일", result: "했어요." }]);
    me = temp.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);

    const agent = await createAgent(blankConfig("카피"), me);

    cast.copy = (await hire(agent.id, { name: "카피" }, me))?.id ?? "";
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    cast.open = (await createTeam("마케팅", me))?.id ?? "";
    cast.secret = (await createTeam("인수 준비", me, new Date(), { visibility: "private" }))?.id ?? "";

    for (const team of [cast.open, cast.secret])
    {
        await addTeamMember(team, { type: "instance", instanceId: cast.copy }, me);
    }

    cast.dm = (await startSession({ text: "나만 보는 일" }, me)).id;
    cast.agentDm = (await startInstanceSession(cast.copy, { text: TODAY }, me))?.id ?? "";
    await settle(cast.dm, me);
    await settle(cast.agentDm, me);
});

afterAll(() => temp.cleanup());

describe("비공개 채널(12b)", () =>
{
    it("비공개 채널은 구성원이 아닌 사람의 목록에서 빠지고 상세는 404 다. 그 채널의 드라이브 공간도 같다", async () =>
    {
        const scope = { kind: "team", teamId: cast.secret } as const;

        expect((await listTeams(colleague)).map((team) => team.id)).not.toContain(cast.secret);
        expect(await getTeam(cast.secret, colleague)).toBeUndefined();
        expect(await channelFeed(scope, colleague)).toBeUndefined();
        expect(await channelStanding(scope, colleague)).toBeUndefined();
        expect((await listSpaces({ type: "user_actor", userId: COLLEAGUE_USER.id }, colleague))?.map((space) => space.scope)).not.toContainEqual(scope);
        expect(await listSpace(scope, { type: "user_actor", userId: COLLEAGUE_USER.id }, colleague)).toBeUndefined();
    });

    it("비공개 채널에는 들어오는 길이 없고, 말을 남기려 해도 없는 채널로 답한다", async () =>
    {
        const scope = { kind: "team", teamId: cast.secret } as const;

        expect(await joinChannel(scope, colleague)).toEqual({ kind: "missing" });
        expect(await postToChannel(scope, { text: `@카피 ${TODAY}` }, colleague)).toEqual({ kind: "missing" });
    });

    it("비공개 채널의 스레드는 구성원이 아닌 사람에게 없는 세션이다", async () =>
    {
        const posted = await postToChannel({ kind: "team", teamId: cast.secret }, { text: `@카피 ${TODAY}` }, me);
        const session = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        await settle(session, me);
        cast.secretThread = session;

        expect(session).not.toBe("");
        expect((await listSessions(colleague)).map((row) => row.id)).not.toContain(session);
        expect(await sessionSummary(session, colleague)).toBeUndefined();
        expect(await sessionSummary(session, me)).toBeDefined();
    });
});

describe("받은편지함(12b)", () =>
{
    it("비공개 채널의 세션이 올린 보고는 그 채널을 볼 수 없는 사람의 받은편지함에 서지 않는다", async () =>
    {
        const posted = await postToInbox({ title: "인수 준비 진행 상황" }, { type: "session_actor", sessionId: cast.secretThread, instanceId: cast.copy, channel: { kind: "team", teamId: cast.secret } }, me);
        const id = posted.ok ? posted.notification.id : "";

        expect((await listInbox(colleague)).map((notification) => notification.id)).not.toContain(id);
        expect(await readNotification(id, colleague)).toBeUndefined();
        expect((await listInbox(me)).map((notification) => notification.id)).toContain(id);
    });
});

describe("공개 채널(12b)", () =>
{
    it("공개 채널은 구성원이 아니어도 보지만, 에이전트를 부르려면 들어와야 한다", async () =>
    {
        const scope = { kind: "team", teamId: cast.open } as const;

        expect(await channelFeed(scope, colleague)).toMatchObject({ name: "마케팅" });
        expect(await channelStanding(scope, colleague)).toEqual({ visibility: "public", member: false, canJoin: true });
        expect(await postToChannel(scope, { text: `@카피 ${TODAY}` }, colleague)).toEqual({ kind: "not-member" });
    });

    it("공개 채널에 한 번에 들어오면 팀원이 되어 에이전트를 부르고, 그 스레드는 채널을 볼 수 있는 사람이 모두 본다", async () =>
    {
        const scope = { kind: "team", teamId: cast.open } as const;
        const joined = await joinChannel(scope, colleague);
        const posted = await postToChannel(scope, { text: `@카피 ${TODAY}` }, colleague);
        const session = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        await settle(session, colleague);

        expect(joined).toEqual({ kind: "joined", standing: { visibility: "public", member: true, canJoin: false } });
        expect((await getTeam(cast.open, me))?.members).toContainEqual(expect.objectContaining({ type: "user", userId: COLLEAGUE_USER.id }));
        expect(await sessionSummary(session, me)).toBeDefined();
        expect(await joinChannel(scope, colleague)).toMatchObject({ kind: "joined" });
    });

    it("구성원이 아닌 사람은 공개 채널의 스레드에 답하지 못한다", async () =>
    {
        const outsider = kernelFor(me.tenantId, { kind: "person", userId: "00000000-0000-4000-8000-0000000001a1", role: "member", name: "새 사람" }, temp.config);

        await me.store.ensureMember(me.tenantId, { userId: "00000000-0000-4000-8000-0000000001a1", role: "member", name: "새 사람" });

        const posted = await postToChannel({ kind: "team", teamId: cast.open }, { text: `@카피 ${TODAY}` }, me);
        const root = posted.kind === "posted" ? posted.id : "";

        await settle(posted.kind === "posted" ? posted.sessionId ?? "" : "", me);

        expect(await replyInThread(root, { text: "끼어들기" }, outsider)).toEqual({ kind: "not-member" });
    });
});

describe("DM 과 최근 세션(12b)", () =>
{
    it("남의 DM 은 목록에서 빠지고 상세는 404 다. 번호를 알아도 구독하거나 멈추거나 그 작업 폴더의 파일을 읽지 못한다", async () =>
    {
        const theirs = (await listSessions(colleague)).map((row) => row.id);

        expect(theirs).not.toContain(cast.dm);
        expect(theirs).not.toContain(cast.agentDm);
        expect(await sessionSummary(cast.dm, colleague)).toBeUndefined();
        expect(await subscribe(cast.agentDm, 0, () => undefined, colleague)).toBeUndefined();
        expect(await interruptSession(cast.agentDm, colleague)).toBe(false);
        expect(await sessionFiles(cast.dm, colleague)).toEqual([]);
        expect(await readSessionFile(cast.dm, "README.md", colleague)).toEqual({ ok: false, reason: "missing" });
        expect(await widgetGrant("아무 앱", cast.dm, colleague)).toBeUndefined();
        expect((await sessionFiles(cast.dm, me)).length).toBeGreaterThan(0);
    });

    it("연 사람은 제 DM 을 보고, 조직의 소유자는 남의 DM 도 본다", async () =>
    {
        const mine = (await startSession({ text: "나만 보는 일" }, colleague)).id;

        await settle(mine, colleague);

        expect((await listSessions(colleague)).map((row) => row.id)).toContain(mine);
        expect(await sessionSummary(mine, me)).toBeDefined();
        expect(await sessionSummary(cast.dm, me)).toBeDefined();
    });
});

describe("채널을 만든 사람(12b)", () =>
{
    it("사람이 팀이나 프로젝트를 열면 그 사람이 첫 구성원이라 바로 에이전트를 부를 수 있다", async () =>
    {
        const team = await createTeam("동료의 팀", colleague, new Date(), { visibility: "private" });
        const loose = await createProject("동료의 프로젝트", colleague, new Date(), "private");
        const bare = await createTeam("사람 없는 팀", me, new Date(), { joinCreator: false });
        const opened = await openProject({ name: "팀과 연 프로젝트", teamIds: [], originTeamId: bare?.id ?? "", visibility: "private" }, me);

        expect(team?.members).toEqual([expect.objectContaining({ type: "user", userId: COLLEAGUE_USER.id })]);
        expect(await channelStanding({ kind: "project", projectId: loose.id }, colleague)).toMatchObject({ visibility: "private", member: true });
        expect(opened.kind === "opened" ? opened.project.invitees.map((invitee) => invitee.type === "user" ? invitee.userId : "") : []).toEqual([LOCAL_USER.id]);
    });

    it("비공개 프로젝트는 참여한 이가 아닌 사람의 목록에서 빠지고 상세는 없다", async () =>
    {
        const secret = await createProject("기밀 프로젝트", me, new Date(), "private");

        expect((await listProjects(colleague)).map((project) => project.id)).not.toContain(secret.id);
        expect(await getProject(secret.id, colleague)).toBeUndefined();
        expect(await getProject(secret.id, me)).toBeDefined();
    });
});
