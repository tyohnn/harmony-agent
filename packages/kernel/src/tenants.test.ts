import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import { type Principal } from "@os-playground/org";
import { SEO_GEO_TEAM } from "@os-playground/collab/testing/seo-geo-team";

import { installApp, getApp, listApps } from "./apps";
import { NEIGHBOR_TENANT, NEIGHBOR_USER } from "./auth/seed";
import { listSessions, sessionSummary } from "./catalog";
import { channelFeed, postToChannel } from "./channels";
import { kernelFor, kernelForRow, LOCAL_USER, systemKernel, type KernelConfig } from "./config";
import { listSpace, listSpaces } from "./drive";
import { grantTenant, sessionGrant, verifyGrant } from "./grants";
import { signHook } from "./hooks";
import { openDownload, signedFileUrl } from "./app-files";
import { createAgent, getInstance, hire, listInstances } from "./instances";
import { answer, flushSession, subscribe } from "./registry";
import { tickClock } from "./scheduler";
import { addTeamMember, createTeam, getTeam, listTeams } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";
import { interruptSession, sendNow, stopTask, unqueue } from "./turn-controls";
import { startSession } from "./turns";
import { hookSecret, receiveHook } from "./wake";
import { saveTemplate } from "./templates";
import { previewInjection } from "./template-inject";
import { receiveAppEvent } from "./app-event-inbox";

/**
 * 조직 사이의 격리(12단계). 로컬 조직(나)과 이웃 조직(이웃)이 같은 장부에 서고, 서로의 팀 · 채널 · 배포 · 세션 · 드라이브 공간 · 설치한 앱을
 * 보지 못한다. 사람 없이 도는 길은 장부의 줄이나 서명한 열쇠가 정한 조직에 선다.
 */
const TODAY = "오늘 할 일을 정리해 줘";
const HIRED = new Date("2026-11-04T00:00:00.000Z");
const NINE = new Date("2026-11-05T00:00:20.000Z");

const NEIGHBOR: Principal = { kind: "person", userId: NEIGHBOR_USER.id, role: "owner", name: NEIGHBOR_USER.name };

let temp: TempRoot;
let mine: KernelConfig;
let theirs: KernelConfig;
const cast = { team: "", deployment: "", theirDeployment: "", session: "" };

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
    temp = tempRoot("kernel-tenants-", [{ prompt: TODAY, result: "정리했어요." }, { prompt: "가의 일", result: "했어요." }]);
    mine = temp.config;
    theirs = kernelFor(NEIGHBOR_TENANT.id, NEIGHBOR, temp.config);

    await mine.store.ensureTenant(NEIGHBOR_TENANT);
    await mine.store.ensureMember(NEIGHBOR_TENANT.id, { userId: NEIGHBOR_USER.id, role: "owner", name: NEIGHBOR_USER.name });

    const agent = await createAgent(blankConfig("아침 정리"), mine);
    const theirAgent = await createAgent(blankConfig("이웃 정리"), theirs);
    const team = await createTeam("가 팀", mine);

    cast.team = team?.id ?? "";
    cast.deployment = (await hire(agent.id, { name: "아침 정리", initialMessage: TODAY, schedule: { type: "cron", expression: "0 9 * * *", timezone: "Asia/Seoul" } }, mine, HIRED))?.id ?? "";
    cast.theirDeployment = (await hire(theirAgent.id, { name: "이웃 정리", initialMessage: TODAY, schedule: { type: "cron", expression: "0 9 * * *", timezone: "Asia/Seoul" } }, theirs, HIRED))?.id ?? "";
    await addTeamMember(cast.team, { type: "instance", instanceId: cast.deployment }, mine);

    cast.session = (await startSession({ text: "가의 일" }, mine)).id;
    await settle(cast.session, mine);

    expect((await installApp({ id: "mine-app", name: "가의 앱", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, mine)).ok).toBe(true);
});

afterAll(() => temp.cleanup());

describe("두 조직의 사람", () =>
{
    it("서로의 팀 · 채널 · 배포 · 세션 · 드라이브 공간 · 설치한 앱을 목록에서 보지 못하고, 번호로 찾아도 없는 것으로 답한다", async () =>
    {
        expect((await listTeams(theirs)).map((team) => team.id)).not.toContain(cast.team);
        expect(await getTeam(cast.team, theirs)).toBeUndefined();
        expect(await channelFeed({ kind: "team", teamId: cast.team }, theirs)).toBeUndefined();
        expect((await listInstances(theirs)).map((instance) => instance.id)).toEqual([cast.theirDeployment]);
        expect(await getInstance(cast.deployment, theirs)).toBeUndefined();
        expect((await listSessions(theirs)).map((session) => session.id)).not.toContain(cast.session);
        expect(await sessionSummary(cast.session, theirs)).toBeUndefined();
        expect(await subscribe(cast.session, 0, () => undefined, theirs)).toBeUndefined();
        expect((await listSpaces({ type: "user_actor", userId: NEIGHBOR_USER.id }, theirs))?.map((space) => space.scope)).not.toContainEqual({ kind: "team", teamId: cast.team });
        expect(await listSpace({ kind: "team", teamId: cast.team }, { type: "user_actor", userId: NEIGHBOR_USER.id }, theirs)).toBeUndefined();
        expect((await listApps(theirs)).map((app) => app.id)).not.toContain("mine-app");
        expect(await getApp("mine-app", theirs)).toBeUndefined();
        expect(await getApp("mine-app", mine)).toBeDefined();
    });

    it("다른 조직의 채널에는 말을 남기지 못하고, 시스템은 사람의 말을 남기지 못한다", async () =>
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

    it("템플릿은 부른 사람이 구성원인 조직에만 넣고, 구성원이 아닌 조직이면 계획도 세우지 않는다", async () =>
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

describe("사람 없이 도는 길", () =>
{
    it("시계는 조직마다 깨우고, 일정으로 깨운 세션은 그 배포의 조직에 서며 연 사람이 없다", async () =>
    {
        expect(await tickClock(temp.config, NINE)).toMatchObject({ deployments: 2 });

        const [run] = await mine.store.listRuns(mine.tenantId, cast.deployment);
        const [theirRun] = await theirs.store.listRuns(theirs.tenantId, cast.theirDeployment);
        const theirSession = await theirs.store.getSession(theirs.tenantId, theirRun?.sessionId ?? "");

        expect(await mine.store.getSession(mine.tenantId, run?.sessionId ?? "")).toMatchObject({ instanceId: cast.deployment });
        expect(theirSession).toMatchObject({ instanceId: cast.theirDeployment, tenantId: NEIGHBOR_TENANT.id });
        expect(theirSession?.openedBy).toBeUndefined();
        expect(await mine.store.getSession(mine.tenantId, theirRun?.sessionId ?? "")).toBeUndefined();

        await settle(theirRun?.sessionId ?? "", theirs);
        await settle(run?.sessionId ?? "", mine);
    });

    it("웹훅은 장부의 배포가 정한 조직으로 깨우고, 없는 배포면 조직을 찾지 못한다", async () =>
    {
        const config = await kernelForRow({ kind: "deployment", id: cast.theirDeployment }, "hook", temp.config);
        const body = JSON.stringify({ message: "이웃에게 온 일" });
        const secret = await hookSecret(cast.theirDeployment, { rotate: false }, theirs, NINE) ?? "";
        const timestamp = String(Math.floor(NINE.getTime() / 1000));
        const received = config === undefined ? undefined : await receiveHook(cast.theirDeployment, { headers: { id: "msg_t", timestamp, signature: signHook(secret, "msg_t", timestamp, body) }, body }, config, NINE);

        expect(config).toMatchObject({ tenantId: NEIGHBOR_TENANT.id, principal: { kind: "system", via: "hook" } });
        expect(received?.kind).toBe("ran");
        expect(await kernelForRow({ kind: "deployment", id: "00000000-0000-4000-8000-0000000000ff" }, "hook", temp.config)).toBeUndefined();
        expect(await receiveHook(cast.theirDeployment, { headers: { id: "msg_m", timestamp, signature: signHook(secret, "msg_m", timestamp, body) }, body }, systemKernel(mine.tenantId, "hook", mine), NINE)).toMatchObject({ kind: "rejected" });

        const session = received?.kind === "ran" ? received.run.sessionId ?? "" : "";

        await settle(session, theirs);
    });

    it("앱 이벤트는 장부의 구독이 정한 조직으로 받고, 다른 조직으로 부르면 그 구독이 없는 것과 같다", async () =>
    {
        const secret = `whsec_${"A".repeat(43)}=`;
        const subscription = await theirs.store.saveAppSubscription(theirs.tenantId, { id: crypto.randomUUID(), appId: "their-app", deploymentId: cast.theirDeployment, eventNames: ["card.added"], secret, status: "active", now: NINE.toISOString() });
        const body = JSON.stringify({ type: "verification", challenge: "c-1" });
        const timestamp = String(Math.floor(NINE.getTime() / 1000));
        const headers = { id: "evt_1", timestamp, signature: signHook(secret, "evt_1", timestamp, body) };
        const config = await kernelForRow({ kind: "app_subscription", id: subscription?.id ?? "" }, "app-event", temp.config);

        expect(config).toMatchObject({ tenantId: NEIGHBOR_TENANT.id, principal: { kind: "system", via: "app-event" } });
        expect(config === undefined ? undefined : await receiveAppEvent("their-app", subscription?.id ?? "", { headers, body }, config, NINE)).toEqual({ kind: "challenge", reply: { challenge: "c-1" } });
        expect(await receiveAppEvent("their-app", subscription?.id ?? "", { headers, body }, systemKernel(mine.tenantId, "app-event", mine), NINE)).toEqual({ kind: "rejected" });
    });

    it("앱의 열쇠는 그 조직을 정하고, 다른 조직의 세션에는 듣지 않는다", () =>
    {
        const grant = sessionGrant("mine-app", cast.session, mine.tenantId, NINE);

        expect(grantTenant(grant.token, NINE)).toBe(mine.tenantId);
        expect(verifyGrant(grant.token, "mine-app", cast.session, mine.tenantId, NINE)).toBe(true);
        expect(verifyGrant(grant.token, "mine-app", cast.session, theirs.tenantId, NINE)).toBe(false);
        expect(grantTenant(`${grant.token}x`, NINE)).toBeUndefined();
    });

    it("내려받기 주소는 조직을 함께 서명해서, 주소의 조직을 바꿔 적으면 받지 못한다", async () =>
    {
        const fileId = "file_000000000000000000000000";
        const url = new URL(signedFileUrl(cast.session, fileId, mine.tenantId, NINE.getTime()));
        const query = { session: url.searchParams.get("session") ?? "", expires: url.searchParams.get("expires") ?? "", signature: url.searchParams.get("signature") ?? "" };

        expect(url.searchParams.get("tenant")).toBe(mine.tenantId);
        expect(await openDownload(fileId, query, systemKernel(url.searchParams.get("tenant") ?? "", "download", mine), NINE.getTime())).toEqual({ ok: false, reason: "missing" });
        expect(await openDownload(fileId, query, systemKernel(theirs.tenantId, "download", mine), NINE.getTime())).toEqual({ ok: false, reason: "forbidden" });
    });
});
