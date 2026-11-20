import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { listSessions, readSessionFile, sessionFilePath, sessionFiles, sessionSummary } from "./catalog";
import { channelStanding, joinChannel } from "./channel-access";
import { channelFeed, postToChannel, replyInThread } from "./channels";
import { kernelFor, LOCAL_USER, systemKernel, type KernelConfig } from "./config";
import { listSpace, listSpaces } from "./drive";
import { listInbox, postToInbox, readNotification } from "./inbox";
import { createAgent, hire } from "./instances";
import { getProject, listProjects, openProject, updateProject } from "./projects";
import { flushSession, subscribe } from "./registry";
import { sessionVisible, withSessionCredentials } from "./session-spec";
import { addTeamMember, createTeam, getTeam, listTeams, removeTeamMember } from "./teams";
import { exportTeam } from "./templates";
import { ledTeamInLedger, projectInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";
import { interruptSession } from "./turn-controls";
import { startInstanceSession, startSession } from "./turns";
import { setDeploymentStatus } from "./wake";
import { callWidgetTool, widgetList } from "./widget-calls";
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

/** 세션의 턴이 끝날 때까지 기다린다 */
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
    it("공개 채널은 구성원이 아니어도 보지만, 에이전트를 멘션하려면 들어와야 한다", async () =>
    {
        const scope = { kind: "team", teamId: cast.open } as const;

        expect(await channelFeed(scope, colleague)).toMatchObject({ name: "마케팅" });
        expect(await channelStanding(scope, colleague)).toEqual({ visibility: "public", member: false, canJoin: true });
        expect(await postToChannel(scope, { text: `@카피 ${TODAY}` }, colleague)).toEqual({ kind: "not-member" });
    });

    it("공개 채널에 한 번에 들어오면 팀원이 되어 에이전트를 멘션하고, 그 스레드는 채널을 볼 수 있는 사람이 모두 본다", async () =>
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
    it("사람이 팀이나 프로젝트를 열면 그 사람이 첫 구성원이라 바로 에이전트를 멘션할 수 있다", async () =>
    {
        const team = await createTeam("동료의 팀", colleague, new Date(), { visibility: "private" });
        const loose = await projectInLedger("동료의 프로젝트", colleague, { visibility: "private" });
        const bare = await ledTeamInLedger(me, "사람 없는 팀");
        const opened = await openProject({ name: "팀과 연 프로젝트", teamIds: [], originTeamId: bare.teamId, visibility: "private" }, me);

        expect(team?.members).toEqual([expect.objectContaining({ type: "user", userId: COLLEAGUE_USER.id })]);
        expect(await channelStanding({ kind: "project", projectId: loose.id }, colleague)).toMatchObject({ visibility: "private", member: true });
        expect(opened.kind === "opened" ? opened.project.invitees.map((invitee) => invitee.type === "user" ? invitee.userId : "") : []).toEqual([LOCAL_USER.id]);
    });

    it("비공개 프로젝트는 참여한 이가 아닌 사람의 목록에서 빠지고 상세는 없다", async () =>
    {
        const secret = await projectInLedger("기밀 프로젝트", me, { visibility: "private" });

        expect((await listProjects(colleague)).map((project) => project.id)).not.toContain(secret.id);
        expect(await getProject(secret.id, colleague)).toBeUndefined();
        expect(await getProject(secret.id, me)).toBeDefined();
    });
});

describe("Vercel 보안 검토가 짚은 자리(2026-11-06)", () =>
{
    it("같은 에이전트의 세션들이 홈을 함께 써도, 다른 사람 세션의 첨부와 고용한 에이전트의 기억은 내 세션의 파일 창구로 열리지 않는다", async () =>
    {
        const mine = (await startInstanceSession(cast.copy, { text: TODAY, uploads: [{ name: "인수 계약서.txt", mediaType: "text/plain", data: Buffer.from("비밀 조건").toString("base64") }] }, me))?.id ?? "";

        await settle(mine, me);

        // ⚠ 동료는 남이 고용한 에이전트로 세션을 열지 못한다(2026-11-20). 같은 에이전트의 다른 세션은 사람 없는 길(일정)이 연 세션이다
        expect(await startInstanceSession(cast.copy, { text: TODAY }, colleague)).toBeUndefined();

        const theirs = (await startInstanceSession(cast.copy, { text: TODAY }, systemKernel(me.tenantId, "schedule", me)))?.id ?? "";

        await settle(theirs, colleague);

        const tree = await sessionFiles(mine, me);
        const attachments = tree.find((node) => node.path === ".attachments");
        const path = attachments?.children?.[0]?.children?.[0]?.path ?? "";

        expect(path).toMatch(new RegExp(`^\\.attachments/${mine}/.+인수 계약서\\.txt$`));
        expect(await readSessionFile(mine, path, me)).toMatchObject({ ok: true, text: "비밀 조건" });
        expect(await readSessionFile(theirs, path, colleague)).toEqual({ ok: false, reason: "outside" });
        expect(await sessionFilePath(theirs, path, colleague)).toBeUndefined();
        expect((await sessionFiles(theirs, colleague)).map((node) => node.path)).not.toContain(".attachments");
        expect((await sessionFiles(theirs, colleague)).map((node) => node.path)).not.toContain(".memory");
        expect(await readSessionFile(theirs, ".memory/카피/org/MEMORY.md", colleague)).toEqual({ ok: false, reason: "outside" });
    });

    it("비공개 팀을 볼 수 없는 사람은 그 팀을 템플릿으로 뽑지도, 팀원을 빼지도 못한다", async () =>
    {
        expect(await exportTeam(cast.secret, colleague)).toBeUndefined();
        expect(await exportTeam(cast.secret, me)).toBeDefined();
        expect(await removeTeamMember(cast.secret, { type: "instance", instanceId: cast.copy }, colleague)).toEqual({ kind: "missing" });
        expect((await getTeam(cast.secret, me))?.members).toContainEqual(expect.objectContaining({ type: "instance", instanceId: cast.copy }));
    });

    it("비공개 프로젝트를 볼 수 없는 사람은 그 프로젝트를 고치지 못하고 답으로 내용을 받지 못한다", async () =>
    {
        const secret = await projectInLedger("인수 실사", me, { visibility: "private" });

        expect(await updateProject(secret.id, { name: "바꿨지롱", pinned: false }, colleague)).toBeUndefined();
        expect((await getProject(secret.id, me))?.name).toBe("인수 실사");
    });

    it("볼 수 없는 세션의 번호로는 그 세션의 자격 증명을 쓰지 못하고, 화면의 도구 · 목록 호출하기는 거절된다", async () =>
    {
        expect(await sessionVisible(cast.dm, colleague)).toBe(false);
        expect(await sessionVisible(cast.dm, me)).toBe(true);
        expect((await withSessionCredentials(cast.dm, colleague)).runner).toEqual({ kind: "nobody" });
        expect(await callWidgetTool("sample-todo", "add_card", {}, { sessionId: cast.dm }, colleague)).toEqual({ ok: false, reason: "forbidden" });
        expect(await widgetList("sample-todo", "tools", colleague, cast.dm)).toEqual({ ok: false, reason: "forbidden" });
    });

    it("볼 수 없는 비공개 팀의 코디네이터인 고용한 에이전트를 보관하려 하면, 거절은 그 팀의 이름 · 번호 없이 수로만 알린다", async () =>
    {
        // ⚠ 고용한 에이전트는 고용한 사람만 움직인다(2026-11-20). 동료가 고용한 에이전트가 동료가 볼 수 없는 비공개 팀의 팀장인 장면이다
        const hidden = await ledTeamInLedger(colleague, "숨은 팀", "private");

        expect(await setDeploymentStatus(hidden.leadId, "archive", colleague)).toEqual({ kind: "coordinating", channels: [], hidden: 1 });
    });
});
