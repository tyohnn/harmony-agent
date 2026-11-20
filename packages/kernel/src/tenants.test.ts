import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal, type TriggerTemplate } from "@os-playground/agents";
import { SEO_GEO_TEAM } from "@os-playground/agents/testing/seo-geo-team";

import { installApp, getApp, listApps } from "./apps";
import { NEIGHBOR_TENANT, NEIGHBOR_USER } from "./auth/seed";
import { listSessions, sessionSummary } from "./catalog";
import { channelFeed, postToChannel } from "./channels";
import { kernelFor, kernelForRow, LOCAL_USER, systemKernel, type KernelConfig } from "./config";
import { listSpace, listSpaces } from "./drive";
import { grantTenant, sessionGrant, verifyGrant } from "./grants";
import { signHook } from "./hooks";
import { openDownload, signedFileUrl } from "./app-files";
import { createAgent, getAgentInstance, hire, listAgentInstances } from "./instances";
import { answer, flushSession, subscribe } from "./registry";
import { tickClock } from "./scheduler";
import { addTeamMember, createTeam, getTeam, listTeams } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";
import { interruptSession, sendNow, stopTask, unqueue } from "./turn-controls";
import { startSession } from "./turns";
import { projectTriggerSecret, receiveProjectHook } from "./project-triggers";
import { inviteToProject } from "./projects";
import { receiveTriggerAppEvent } from "./trigger-app-events";
import { projectInLedger } from "./testing/fixtures";
import { saveTemplate } from "./templates";
import { previewInjection } from "./template-inject";

/**
 * 조직 사이의 격리(12단계). 로컬 조직(나)과 이웃 조직(이웃)이 같은 DB 에 서고, 서로의 팀 · 채널 · 고용한 에이전트 · 세션 · 드라이브 공간 · 설치한 앱을
 * 보지 못한다. 사람 없이 실행되는 길은 DB 의 줄이나 서명한 키가 정한 조직에 선다.
 */
const TODAY = "오늘 할 일을 정리해 줘";
const HIRED = new Date("2026-11-04T00:00:00.000Z");
const NINE = new Date("2026-11-05T00:00:20.000Z");

const NEIGHBOR: Principal = { kind: "person", userId: NEIGHBOR_USER.id, role: "owner", name: NEIGHBOR_USER.name };

let temp: TempRoot;
let mine: KernelConfig;
let theirs: KernelConfig;
const cast = { team: "", deployment: "", theirDeployment: "", session: "", theirProject: "", theirHook: "" };

/** 아침 9시 스케줄러와 웹훅의 본. 에이전트를 프로젝트에 더하면 그 프로젝트의 트리거가 된다 */
const TRIGGERS: ReadonlyArray<TriggerTemplate> = [{ kind: "schedule", cron: "0 9 * * *", timezone: "Asia/Seoul", message: TODAY }, { kind: "webhook", message: TODAY }];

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
    temp = tempRoot("kernel-tenants-", [{ prompt: TODAY, result: "정리했어요." }, { prompt: "가의 일", result: "했어요." }]);
    mine = temp.config;
    theirs = kernelFor(NEIGHBOR_TENANT.id, NEIGHBOR, temp.config);

    await mine.store.ensureTenant(NEIGHBOR_TENANT);
    await mine.store.ensureMember(NEIGHBOR_TENANT.id, { userId: NEIGHBOR_USER.id, role: "owner", name: NEIGHBOR_USER.name });

    const agent = await createAgent({ ...blankConfig("아침 정리"), triggers: TRIGGERS }, mine);
    const theirAgent = await createAgent({ ...blankConfig("이웃 정리"), triggers: TRIGGERS }, theirs);
    const team = await createTeam("가 팀", mine);

    cast.team = team?.id ?? "";
    cast.deployment = (await hire(agent.id, { name: "아침 정리", initialMessage: TODAY }, mine, HIRED))?.id ?? "";
    cast.theirDeployment = (await hire(theirAgent.id, { name: "이웃 정리", initialMessage: TODAY }, theirs, HIRED))?.id ?? "";
    await addTeamMember(cast.team, { type: "instance", instanceId: cast.deployment }, mine);

    // ⚠ 스케줄러 · 웹훅은 프로젝트의 트리거다(2026-11-18). 두 조직에 프로젝트를 열고 고용한 에이전트를 더해 그 에이전트 정의의 트리거를 줄로 복사한다
    const myProject = await projectInLedger("가 출시", mine, { now: HIRED });
    const theirProject = await projectInLedger("나 출시", theirs, { now: HIRED });

    await inviteToProject(myProject.id, { type: "instance", instanceId: cast.deployment }, mine, HIRED);
    await inviteToProject(theirProject.id, { type: "instance", instanceId: cast.theirDeployment }, theirs, HIRED);
    cast.theirProject = theirProject.id;
    cast.theirHook = (await theirs.store.listProjectTriggers(theirs.tenantId, theirProject.id)).find((row) => row.kind === "webhook")?.id ?? "";

    cast.session = (await startSession({ text: "가의 일" }, mine)).id;
    await settle(cast.session, mine);

    expect((await installApp({ id: "mine-app", name: "가의 앱", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, mine)).ok).toBe(true);
});

afterAll(() => temp.cleanup());

describe("두 조직의 사람", () =>
{
    it("서로의 팀 · 채널 · 고용한 에이전트 · 세션 · 드라이브 공간 · 설치한 앱을 목록에서 보지 못하고, 번호로 찾아도 없는 것으로 답한다", async () =>
    {
        expect((await listTeams(theirs)).map((team) => team.id)).not.toContain(cast.team);
        expect(await getTeam(cast.team, theirs)).toBeUndefined();
        expect(await channelFeed({ kind: "team", teamId: cast.team }, theirs)).toBeUndefined();
        expect((await listAgentInstances(theirs)).map((instance) => instance.id)).toContain(cast.theirDeployment);
        expect((await listAgentInstances(theirs)).map((instance) => instance.id)).not.toContain(cast.deployment);
        expect(await getAgentInstance(cast.deployment, theirs)).toBeUndefined();
        expect((await listSessions(theirs)).map((session) => session.id)).not.toContain(cast.session);
        expect(await sessionSummary(cast.session, theirs)).toBeUndefined();
        expect(await subscribe(cast.session, 0, () => undefined, theirs)).toBeUndefined();
        expect((await listSpaces({ type: "user_actor", userId: NEIGHBOR_USER.id }, theirs))?.map((space) => space.scope)).not.toContainEqual({ kind: "team", teamId: cast.team });
        expect(await listSpace({ kind: "team", teamId: cast.team }, { type: "user_actor", userId: NEIGHBOR_USER.id }, theirs)).toBeUndefined();
        expect((await listApps(theirs)).map((app) => app.id)).not.toContain("mine-app");
        expect(await getApp("mine-app", theirs)).toBeUndefined();
        expect(await getApp("mine-app", mine)).toBeDefined();
    });

    it("다른 조직의 채널에는 말을 남기지 못하고, 시스템은 사람의 메시지를 남기지 못한다", async () =>
    {
        expect(await postToChannel({ kind: "team", teamId: cast.team }, { text: "끼어들기" }, theirs)).toEqual({ kind: "missing" });
        expect(await postToChannel({ kind: "team", teamId: cast.team }, { text: "시계의 말" }, systemKernel(mine.tenantId, "schedule", mine))).toEqual({ kind: "invalid" });
    });

    it("다른 조직의 세션은 번호를 알아도 멈추거나 승인하거나 대기열을 바꾸거나 작업을 멈추지 못한다", async () =>
    {
        expect(await interruptSession(cast.session, theirs)).toBe(false);
        expect(await answer(cast.session, "r1", "allow", theirs)).toBe("missing");
        expect(await unqueue(cast.session, "q1", theirs)).toBe(false);
        expect(await sendNow(cast.session, "q1", theirs)).toBe(false);
        expect(await stopTask(cast.session, "b1", theirs)).toBe(false);
    });

    it("템플릿은 호출한 사람이 구성원인 조직에만 넣고, 구성원이 아닌 조직이면 계획도 세우지 않는다", async () =>
    {
        const saved = await saveTemplate(SEO_GEO_TEAM, {}, mine, NINE);
        const templateId = saved.kind === "saved" ? saved.template.id : "";
        const request = { templateId, version: 1, tenantId: NEIGHBOR_TENANT.id, values: {}, approvers: {}, by: LOCAL_USER.id };

        expect(await previewInjection(request, mine)).toEqual({ kind: "not_member" });

        await mine.store.ensureMember(NEIGHBOR_TENANT.id, { userId: LOCAL_USER.id, role: "member", name: LOCAL_USER.name });

        expect((await previewInjection(request, mine)).kind).not.toBe("not_member");
    });

    it("사람이 연 세션에는 연 사람이 적힌다", async () =>
    {
        expect(await mine.store.getSession(mine.tenantId, cast.session)).toMatchObject({ openedBy: LOCAL_USER.id });
    });
});

describe("사람 없이 실행되는 길", () =>
{
    it("시계는 조직마다 실행하고, 프로젝트의 일정으로 실행한 세션은 그 프로젝트의 조직에 서며 연 사람이 없다", async () =>
    {
        expect(await tickClock(temp.config, NINE)).toMatchObject({ deployments: 2 });

        const [session] = await mine.store.listSessions(mine.tenantId, { instanceId: cast.deployment });
        const [theirSession] = await theirs.store.listSessions(theirs.tenantId, { instanceId: cast.theirDeployment });

        expect(session).toMatchObject({ instanceId: cast.deployment, tenantId: mine.tenantId });
        expect(theirSession).toMatchObject({ instanceId: cast.theirDeployment, tenantId: NEIGHBOR_TENANT.id, projectId: cast.theirProject });
        expect(theirSession?.openedBy).toBeUndefined();
        expect(await mine.store.getSession(mine.tenantId, theirSession?.id ?? "")).toBeUndefined();

        await settle(theirSession?.id ?? "", theirs);
        await settle(session?.id ?? "", mine);
    });

    it("웹훅은 DB 의 트리거가 정한 조직으로 실행하고, 없는 트리거면 조직을 찾지 못한다", async () =>
    {
        const config = await kernelForRow({ kind: "project_trigger", id: cast.theirHook }, "hook", temp.config);
        const body = JSON.stringify({ message: "이웃에게 온 일" });
        const secret = await projectTriggerSecret(cast.theirProject, cast.theirHook, { rotate: false }, theirs);
        const key = typeof secret === "object" ? secret.secret : "";
        const timestamp = String(Math.floor(NINE.getTime() / 1000));
        const received = config === undefined ? undefined : await receiveProjectHook(cast.theirHook, { headers: { id: "msg_t", timestamp, signature: signHook(key, "msg_t", timestamp, body) }, body }, config, NINE);

        expect(config).toMatchObject({ tenantId: NEIGHBOR_TENANT.id, principal: { kind: "system", via: "hook" } });
        expect(received?.kind).toBe("ran");
        expect(await kernelForRow({ kind: "project_trigger", id: "00000000-0000-4000-8000-0000000000ff" }, "hook", temp.config)).toBeUndefined();
        expect(await receiveProjectHook(cast.theirHook, { headers: { id: "msg_m", timestamp, signature: signHook(key, "msg_m", timestamp, body) }, body }, systemKernel(mine.tenantId, "hook", mine), NINE)).toEqual({ kind: "rejected" });

        await settle(received?.kind === "ran" ? received.sessionId : "", theirs);
    });

    it("앱 이벤트는 DB 의 트리거가 정한 조직으로 받고, 다른 조직으로 호출하면 그 줄이 없는 것과 같다", async () =>
    {
        const secret = `whsec_${"A".repeat(43)}=`;
        const [row] = await theirs.store.addProjectTriggers(theirs.tenantId, [{ id: crypto.randomUUID(), projectId: cast.theirProject, instanceId: cast.theirDeployment, kind: "app_event", message: TODAY, appId: "their-app", eventName: "card.added", enabled: true, fromTemplate: false, createdAt: NINE.toISOString() }]) ?? [];

        await theirs.store.setProjectTriggerSecret(theirs.tenantId, row?.id ?? "", secret);

        const body = JSON.stringify({ type: "verification", challenge: "c-1" });
        const timestamp = String(Math.floor(NINE.getTime() / 1000));
        const headers = { id: "evt_1", timestamp, signature: signHook(secret, "evt_1", timestamp, body) };
        const config = await kernelForRow({ kind: "project_trigger", id: row?.id ?? "" }, "app-event", temp.config);

        expect(config).toMatchObject({ tenantId: NEIGHBOR_TENANT.id, principal: { kind: "system", via: "app-event" } });
        expect(config === undefined ? undefined : await receiveTriggerAppEvent(row?.id ?? "", { headers, body }, config, NINE)).toEqual({ kind: "challenge", reply: { challenge: "c-1" } });
        expect(await receiveTriggerAppEvent(row?.id ?? "", { headers, body }, systemKernel(mine.tenantId, "app-event", mine), NINE)).toEqual({ kind: "rejected" });
    });

    it("앱의 키는 그 조직을 정하고, 다른 조직의 세션에는 듣지 않는다", () =>
    {
        const grant = sessionGrant("mine-app", cast.session, mine.tenantId, NINE);

        expect(grantTenant(grant.token, NINE)).toBe(mine.tenantId);
        expect(verifyGrant(grant.token, "mine-app", cast.session, mine.tenantId, NINE)).toBe(true);
        expect(verifyGrant(grant.token, "mine-app", cast.session, theirs.tenantId, NINE)).toBe(false);
        expect(grantTenant(`${grant.token}x`, NINE)).toBeUndefined();
    });

    it("다운로드하기 주소는 조직을 함께 서명해서, 주소의 조직을 바꿔 적으면 받지 못한다", async () =>
    {
        const fileId = "file_000000000000000000000000";
        const url = new URL(signedFileUrl(cast.session, fileId, mine.tenantId, NINE.getTime()));
        const query = { session: url.searchParams.get("session") ?? "", expires: url.searchParams.get("expires") ?? "", signature: url.searchParams.get("signature") ?? "" };

        expect(url.searchParams.get("tenant")).toBe(mine.tenantId);
        expect(await openDownload(fileId, query, systemKernel(url.searchParams.get("tenant") ?? "", "download", mine), NINE.getTime())).toEqual({ ok: false, reason: "missing" });
        expect(await openDownload(fileId, query, systemKernel(theirs.tenantId, "download", mine), NINE.getTime())).toEqual({ ok: false, reason: "forbidden" });
    });
});
