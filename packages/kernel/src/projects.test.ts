import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { systemPrincipal, type Actor } from "@os-playground/agents";

import type { SessionSummary } from "./catalog";
import { localConfig, personOf, type KernelConfig } from "./config";
import { coordinatorLines, getProject, inviteToProject, listProjects, openProject, projectThreads, setProjectCoordinator, tellCoordinator, updateProject, type Project } from "./projects";
import { ensureHarmony, harmonyOf } from "./harmony";
import { forgetSessions } from "./registry";
import { ensureDefaultProject } from "./default-projects";
import { fakeHiggs } from "./testing/fake-higgs";
import { hireInLedger, projectInLedger } from "./testing/fixtures";

let root = "";
let config: KernelConfig;
const previous = process.env.KERNEL_WORKSPACES;

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-projects-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    if (previous === undefined)
    {
        delete process.env.KERNEL_WORKSPACES;
    }
    else
    {
        process.env.KERNEL_WORKSPACES = previous;
    }
});

const summary = (over: Partial<SessionSummary>): SessionSummary => ({
    id: "t", title: "스레드", startedAt: "2026-11-04T00:00:00.000Z", updatedAt: "2026-11-04T00:00:00.000Z", status: "finished", summary: "", pinned: false, archived: false, ...over,
});

describe("프로젝트", () =>
{
    it("새 프로젝트는 고정되지 않은 채로 서고 목록은 늦게 만든 것부터다", async () =>
    {
        // ⚠ 고정은 사람이 「고정하기」로 고른 것이다. 사이드바가 고정한 것을 「고정됨」 묶음에 따로 세운다(2026-12-07)
        await projectInLedger("첫째", config, { now: new Date("2026-11-04T00:00:00Z") });
        await projectInLedger("둘째", config, { now: new Date("2026-11-04T01:00:00Z") });

        expect((await listProjects(config)).map((project) => [project.name, project.pinned])).toEqual([["둘째", false], ["첫째", false]]);
    });

    it("이름을 바꾸고 고정하거나 풀 수 있고, 없는 프로젝트는 바꾸지 않는다", async () =>
    {
        const project = await projectInLedger("셋째", config);

        expect(await updateProject(project.id, { pinned: true }, config)).toMatchObject({ pinned: true });
        expect(await updateProject(project.id, { name: " 넷째 ", pinned: false }, config)).toMatchObject({ name: "넷째", pinned: false });
        expect(await updateProject("00000000-0000-0000-0000-000000000000", { pinned: true }, config)).toBeUndefined();
    });

    it("코디네이터에게 말하면 그 말이 프로젝트 채널 본문에 서고 코디네이터 에이전트의 채널 세션이 받는다. 고용한 에이전트 없는 세션은 열지 않는다", async () =>
    {
        const project = await projectInLedger("README 손보기", config);
        const messageId = await tellCoordinator(project.id, { text: "README 의 오타를 고쳐 줘" }, config);
        const sessions = await config.store.listSessions(config.tenantId, { instanceId: project.coordinator.instanceId });

        expect((await config.store.listChannelMessages(config.tenantId, { kind: "project", projectId: project.id })).map((message) => [message.id, message.text])).toEqual([[messageId, "README 의 오타를 고쳐 줘"]]);
        expect(sessions.map((session) => session.header.channel?.key)).toEqual([`project:${project.id}`]);
        expect((await getProject(project.id, config))?.messages).toEqual([]);
        expect((await projectThreads(project.id, config)).filter((thread) => thread.instanceId === undefined)).toEqual([]);
    });

    it("볼 수 없거나 없는 프로젝트의 코디네이터에게는 말하지 않는다", async () =>
    {
        expect(await tellCoordinator("00000000-0000-4000-8000-000000000000", { text: "안녕" }, config)).toBeUndefined();
    });
});

describe("프로젝트 열기", () =>
{
    const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

    const harmonyId = async (): Promise<string> => (await harmonyOf(config))?.id ?? "";

    it("하모니가 코디네이터를 맡고, 프로젝트 공간이 조직 드라이브 바로 아래에 서며 연 사람은 구성원으로 선다(2026-11-17). 팀 칸은 없다(2026-11-20)", async () =>
    {
        const opened = await openProject({ name: "가을 캠페인" }, config);
        const projectId = opened.kind === "opened" ? opened.project.id : "";

        expect(opened).toMatchObject({ kind: "opened", project: { coordinator: agent(await harmonyId()) } });
        expect(opened.kind === "opened" && ("teamIds" in opened.project || "originTeamId" in opened.project)).toBe(false);
        expect(await config.store.getSpace(config.tenantId, { kind: "project", projectId })).toMatchObject({ scope: { kind: "project", projectId } });
        expect(await getProject(projectId, config)).toMatchObject({ invitees: [{ type: "user", userId: personOf(config)?.userId }] });
    });

    it("프로젝트는 만든 사람 없이 만들 수 없다", async () =>
    {
        const before = (await listProjects(config)).length;
        const system: KernelConfig = { ...config, principal: systemPrincipal("schedule") };

        // 사람 없이 여는 길(일정 · 웹훅처럼 시스템이 부르는 길)은 열지 않는다
        expect(await openProject({ name: "만든 이 없는 프로젝트" }, system)).toEqual({ kind: "no_maker" });
        expect((await listProjects(config)).length).toBe(before);

        // 사람이 열면 그 사람이 만든 사람으로 적힌다
        const opened = await openProject({ name: "만든 이가 있는 프로젝트" }, config);

        expect(opened.kind === "opened" ? opened.project.createdBy : undefined).toBe(personOf(config)?.userId);
    });

    it("코디네이터를 따로 넘기면 에이전트든 사람이든 열지 않는다(coordinator_fixed). 프로젝트의 코디네이터는 고르지 않는다", async () =>
    {
        const before = (await listProjects(config)).length;
        const other = await hireInLedger(config, "다른 에이전트");
        const human: Actor = { type: "user", userId: personOf(config)?.userId ?? "" };

        expect(await openProject({ name: "에이전트가 맡음", coordinator: agent(other) }, config)).toEqual({ kind: "coordinator_fixed" });
        expect(await openProject({ name: "사람이 맡음", coordinator: human }, config)).toEqual({ kind: "coordinator_fixed" });
        expect((await listProjects(config)).length).toBe(before);
    });

    it("프로젝트의 코디네이터는 바꾸지 못한다. 구성원이든 아니든 fixed 이고, 없는 프로젝트는 없는 것(undefined)이다", async () =>
    {
        const projectId = (await projectInLedger("바꾸지 않는 프로젝트", config)).id;
        const memberId = await hireInLedger(config, "홍보 담당");

        await inviteToProject(projectId, agent(memberId), config);

        expect(await setProjectCoordinator(projectId, agent(memberId), config)).toBe("fixed");
        expect(await setProjectCoordinator("00000000-0000-4000-8000-00000000dead", agent(memberId), config)).toBeUndefined();
        expect(await getProject(projectId, config)).toMatchObject({ coordinator: agent(await harmonyId()) });
    });

    it("하모니가 아닌 고용한 에이전트가 맡던 옛 프로젝트는 하모니를 맞출 때(서버가 뜰 때) 하모니로 옮긴다", async () =>
    {
        const lead = await hireInLedger(config, "옛 코디네이터");
        const old = await config.store.createProject(config.tenantId, { id: crypto.randomUUID(), name: "옛 프로젝트", createdAt: new Date().toISOString(), createdBy: personOf(config)?.userId ?? "", pinned: false, coordinator: { type: "instance", instanceId: lead } });

        await ensureHarmony(config, new Date());

        expect(await getProject(old?.id ?? "", config)).toMatchObject({ coordinator: agent(await harmonyId()) });
    });
});

describe("프로젝트를 만든 사람(2026-11-17 · 2026-11-18)", () =>
{
    it("프로젝트는 연 사람이 만든 사람으로 적혀 혼자 다루고, 같은 조직의 다른 사람은 목록 · 상세 · 스레드를 보기만 하며 코디네이터에게 말하지 못한다", async () =>
    {
        const colleagueId = "00000000-0000-4000-8000-0000000000c7";

        await config.store.ensureMember(config.tenantId, { userId: colleagueId, role: "member", name: "동료" });

        const colleague: KernelConfig = { ...config, principal: { kind: "person", userId: colleagueId, role: "member", name: "동료" } };
        const project = await projectInLedger("혼자 하는 일", config);
        const messageId = await tellCoordinator(project.id, { text: "README 의 오타를 고쳐 줘" }, config);

        expect(project.createdBy).toBe(personOf(config)?.userId);
        expect(messageId).toEqual(expect.any(String));
        expect((await listProjects(colleague)).map((each) => each.id)).toContain(project.id);
        expect(await getProject(project.id, colleague)).toBeDefined();
        expect(await tellCoordinator(project.id, { text: "내 말도 들어 줘" }, colleague)).toBeUndefined();
    });

    it("만든 사람이 아니면 이름과 고정을 바꾸지 못한다", async () =>
    {
        const colleagueId = "00000000-0000-4000-8000-0000000000c9";

        await config.store.ensureMember(config.tenantId, { userId: colleagueId, role: "member", name: "동료 셋" });

        const colleague: KernelConfig = { ...config, principal: { kind: "person", userId: colleagueId, role: "member", name: "동료 셋" } };
        const project = await projectInLedger("남이 못 바꾸는 일", config);

        expect(await updateProject(project.id, { pinned: true }, colleague)).toBe("view-only");
        expect(await updateProject(project.id, { name: "바꾼 이름" }, colleague)).toBe("view-only");
        expect(await getProject(project.id, config)).toMatchObject({ name: "남이 못 바꾸는 일", pinned: false });
        expect(await updateProject(project.id, { pinned: true }, config)).toMatchObject({ pinned: true });
    });

    it("사람을 프로젝트에 초대하는 길은 없다. 사람을 초대하면 person 으로 거절하고, 에이전트는 그대로 더한다", async () =>
    {
        const colleagueId = "00000000-0000-4000-8000-0000000000c8";

        await config.store.ensureMember(config.tenantId, { userId: colleagueId, role: "member", name: "동료 둘" });

        const project = await projectInLedger("둘이 못 하는 일", config);
        const agentId = await hireInLedger(config, "조사 담당");

        expect(await inviteToProject(project.id, { type: "user", userId: colleagueId }, config)).toBe("person");
        expect(await inviteToProject(project.id, { type: "instance", instanceId: agentId }, config)).toMatchObject({ invitees: expect.arrayContaining([expect.objectContaining({ type: "instance", instanceId: agentId })]) });
        expect((await getProject(project.id, config))?.invitees.filter((invitee) => invitee.type === "user")).toHaveLength(1);
    });
});

describe("코디네이터의 대화", () =>
{
    const project: Project = { id: "p", tenantId: "t", name: "p", createdAt: "2026-11-04T00:00:00.000Z", createdBy: "u", pinned: true, messages: [{ text: "고쳐 줘", threadId: "a", at: "2026-11-04T00:00:01.000Z" }], coordinator: { type: "instance", instanceId: "하모니" }, invitees: [] };

    it("사람의 메시지와 스레드의 소식을 시각 차례로 늘어놓고, 실행되는 중인 스레드는 소식이 없다", () =>
    {
        const lines = coordinatorLines(project, [
            summary({ id: "a", title: "오타", status: "waiting", updatedAt: "2026-11-04T00:00:05.000Z" }),
            summary({ id: "b", title: "커밋", status: "running", updatedAt: "2026-11-04T00:00:03.000Z" }),
            summary({ id: "c", title: "정리", status: "finished", summary: "README 를 고쳤어요.", updatedAt: "2026-11-04T00:00:04.000Z" }),
        ]);

        expect(lines.map((line) => (line.kind === "said" ? `나: ${line.text}` : `${line.title}${line.text}`))).toEqual([
            "나: 고쳐 줘",
            "정리 스레드가 끝났어요. README 를 고쳤어요.",
            "오타 스레드가 승인을 기다려요. 스레드에서 「허용」이 보이면 눌러 주세요.",
        ]);
    });
});

describe("프로젝트의 드라이브 자리", () =>
{
    it("Higgs 를 켠 배포에서 새로 만든 프로젝트는 higgs 이고, 옛 프로젝트는 native 그대로다", async () =>
    {
        const before = await projectInLedger("Higgs 전", config);
        const withHiggs: KernelConfig = { ...config, higgs: { spaces: fakeHiggs(), prefix: "test-" } };
        const after = await projectInLedger("Higgs 뒤", withHiggs);
        const newcomer = "00000000-0000-4000-8000-0000000003f1";

        await config.store.ensureMember(config.tenantId, { userId: newcomer, role: "member", name: "새로 온 사람" });

        const own = await ensureDefaultProject(withHiggs, newcomer, new Date());

        expect(before.driveBackend).toBeUndefined();
        expect(after.driveBackend).toBe("higgs");
        expect(own?.driveBackend).toBe("higgs");
        expect((await getProject(before.id, withHiggs))?.driveBackend).toBeUndefined();
        expect((await getProject(after.id, config))?.driveBackend).toBe("higgs");
    });
});
