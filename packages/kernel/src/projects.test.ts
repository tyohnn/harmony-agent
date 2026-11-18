import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { systemPrincipal, type Actor } from "@os-playground/agents";

import type { SessionSummary } from "./catalog";
import { localConfig, personOf, type KernelConfig } from "./config";
import { coordinatorLines, getProject, inviteToProject, listProjects, openProject, projectThreads, setProjectCoordinator, tellCoordinator, updateProject, type Project } from "./projects";
import { forgetSessions } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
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
    it("새 프로젝트는 고정된 채로 서고 목록은 늦게 만든 것부터다", async () =>
    {
        await projectInLedger("첫째", config, { now: new Date("2026-11-04T00:00:00Z") });
        await projectInLedger("둘째", config, { now: new Date("2026-11-04T01:00:00Z") });

        expect((await listProjects(config)).map((project) => [project.name, project.pinned])).toEqual([["둘째", true], ["첫째", true]]);
    });

    it("이름을 바꾸고 고정을 풀 수 있고, 없는 프로젝트는 바꾸지 않는다", async () =>
    {
        const project = await projectInLedger("셋째", config);

        expect(await updateProject(project.id, { name: " 넷째 ", pinned: false }, config)).toMatchObject({ name: "넷째", pinned: false });
        expect(await updateProject("00000000-0000-0000-0000-000000000000", { pinned: true }, config)).toBeUndefined();
    });

    it("코디네이터에게 말하면 그 말이 프로젝트 채널 본문에 서고 코디네이터 에이전트의 채널 세션이 받는다. 배포 없는 세션은 열지 않는다", async () =>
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

describe("팀과 함께 여는 프로젝트", () =>
{
    const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

    /** 팀장 에이전트와 팀원 에이전트 하나씩을 둔 팀 */
    const staffedTeam = async (name: string): Promise<{ teamId: string; leadId: string; memberId: string }> =>
    {
        const teamId = (await createTeam(name, config))?.id ?? "";
        const leadId = await hireInLedger(config, `${name} 팀장`);
        const memberId = await hireInLedger(config, `${name} 팀원`);

        await addTeamMember(teamId, agent(leadId), config);
        await addTeamMember(teamId, agent(memberId), config);
        await setTeamLead(teamId, leadId, config);

        return { teamId, leadId, memberId };
    };

    it("연 팀의 팀장이 코디네이터를 맡고, 프로젝트 공간이 어느 팀 아래도 아닌 조직 드라이브 바로 아래에 선다", async () =>
    {
        const marketing = await staffedTeam("마케팅");
        const design = await staffedTeam("디자인");
        const opened = await openProject({ name: "가을 캠페인", teamIds: [design.teamId], originTeamId: marketing.teamId }, config);
        const projectId = opened.kind === "opened" ? opened.project.id : "";

        expect(opened).toMatchObject({ kind: "opened", project: { teamIds: [marketing.teamId, design.teamId], originTeamId: marketing.teamId, coordinator: agent(marketing.leadId) } });
        expect(await config.store.getSpace(config.tenantId, { kind: "project", projectId })).toMatchObject({ scope: { kind: "project", projectId } });
    });

    it("팀 밖의 에이전트를 코디네이터로 선택하면 열지 않고, 초대한 뒤에는 코디네이터로 바꿀 수 있다", async () =>
    {
        const marketing = await staffedTeam("콘텐츠");
        const outsider = await hireInLedger(config, "조사");
        const refused = await openProject({ name: "보고서", teamIds: [], originTeamId: marketing.teamId, coordinator: agent(outsider) }, config);
        const opened = await openProject({ name: "보고서", teamIds: [], originTeamId: marketing.teamId }, config);
        const projectId = opened.kind === "opened" ? opened.project.id : "";

        expect(refused).toEqual({ kind: "outsider_coordinator" });
        expect(await setProjectCoordinator(projectId, agent(outsider), config)).toBe("outsider");

        await inviteToProject(projectId, agent(outsider), config);

        expect(await setProjectCoordinator(projectId, agent(outsider), config)).toMatchObject({ coordinator: agent(outsider), invitees: [agent(outsider)] });
    });

    it("팀 없이 코디네이터 에이전트를 선택해 열면 그 에이전트가 맡고 연 팀은 없으며, 프로젝트 공간도 선다. 연 사람은 구성원으로 선다", async () =>
    {
        const coordinator = await hireInLedger(config, "혼자 맡는 이");
        const opened = await openProject({ name: "팀 없는 프로젝트", teamIds: [], coordinator: agent(coordinator) }, config);
        const projectId = opened.kind === "opened" ? opened.project.id : "";

        expect(opened).toMatchObject({ kind: "opened", project: { teamIds: [], coordinator: agent(coordinator) } });
        expect(opened.kind === "opened" && "originTeamId" in opened.project).toBe(false);
        expect(await config.store.getSpace(config.tenantId, { kind: "project", projectId })).toMatchObject({ scope: { kind: "project", projectId } });
        expect(await getProject(projectId, config)).toMatchObject({ invitees: [{ type: "user", userId: personOf(config)?.userId }] });
    });

    it("프로젝트는 만든 사람 없이 만들 수 없다", async () =>
    {
        const coordinator = await hireInLedger(config, "만든 이를 묻는 이");
        const before = (await listProjects(config)).length;
        const system: KernelConfig = { ...config, principal: systemPrincipal("schedule") };

        // 사람 없이 여는 길(일정 · 웹훅처럼 시스템이 부르는 길)은 열지 않는다
        expect(await openProject({ name: "만든 이 없는 프로젝트", teamIds: [], coordinator: agent(coordinator) }, system)).toEqual({ kind: "no_maker" });
        expect((await listProjects(config)).length).toBe(before);

        // 사람이 열면 그 사람이 만든 사람으로 적힌다
        const opened = await openProject({ name: "만든 이가 있는 프로젝트", teamIds: [], coordinator: agent(coordinator) }, config);

        expect(opened.kind === "opened" ? opened.project.createdBy : undefined).toBe(personOf(config)?.userId);
    });

    it("팀 없이 코디네이터를 선택하지 않으면 열지 않고, 사람이나 조직 밖의 배포를 선택하면 거절한다", async () =>
    {
        const before = (await listProjects(config)).length;
        const human: Actor = { type: "user", userId: personOf(config)?.userId ?? "" };

        expect(await openProject({ name: "맡을 이 없음", teamIds: [] }, config)).toEqual({ kind: "no_coordinator" });
        expect(await openProject({ name: "사람이 맡음", teamIds: [], coordinator: human }, config)).toEqual({ kind: "human_coordinator" });
        expect(await openProject({ name: "없는 배포", teamIds: [], coordinator: agent("00000000-0000-4000-8000-00000000dead") }, config)).toEqual({ kind: "outsider_coordinator" });
        expect((await listProjects(config)).length).toBe(before);
    });

    it("조직에 없는 팀으로는 프로젝트를 열지 못한다", async () =>
    {
        expect(await openProject({ name: "유령", teamIds: [], originTeamId: "00000000-0000-4000-8000-00000000dead" }, config)).toEqual({ kind: "unknown_team", teamId: "00000000-0000-4000-8000-00000000dead" });
    });

    it("연 팀에 팀장이 없고 코디네이터도 선택하지 않으면 열지 않는다. 코디네이터 없는 프로젝트는 없다", async () =>
    {
        const before = (await listProjects(config)).length;
        const leaderless = (await createTeam("팀장 없는 팀", config))?.id ?? "";

        expect(await openProject({ name: "맡을 이 없는 프로젝트", teamIds: [], originTeamId: leaderless }, config)).toEqual({ kind: "no_coordinator" });
        expect((await listProjects(config)).length).toBe(before);
    });

    it("사람은 코디네이터를 맡지 못한다. 열 때 선택하면 열지 않고, 연 뒤에 바꾸려 하면 human 이며, 팀원이어도 같다", async () =>
    {
        const marketing = await staffedTeam("홍보");
        const human: Actor = { type: "user", userId: personOf(config)?.userId ?? "" };

        await addTeamMember(marketing.teamId, human, config);

        const refused = await openProject({ name: "사람이 맡는 프로젝트", teamIds: [], originTeamId: marketing.teamId, coordinator: human }, config);
        const opened = await openProject({ name: "에이전트가 맡는 프로젝트", teamIds: [], originTeamId: marketing.teamId }, config);
        const projectId = opened.kind === "opened" ? opened.project.id : "";

        expect(refused).toEqual({ kind: "human_coordinator" });
        expect(await setProjectCoordinator(projectId, human, config)).toBe("human");
        expect(await setProjectCoordinator(projectId, agent(marketing.memberId), config)).toMatchObject({ coordinator: agent(marketing.memberId) });
    });

    it("공개 프로젝트를 볼 수만 있는 사람(만든 사람이 아닌 사람)은 코디네이터를 바꾸지 못한다(보안 리뷰 2026-11-06 · 2026-11-18)", async () =>
    {
        const marketing = await staffedTeam("광고");
        const opened = await openProject({ name: "보기만 하는 프로젝트", teamIds: [], originTeamId: marketing.teamId }, config);
        const projectId = opened.kind === "opened" ? opened.project.id : "";
        const viewer = crypto.randomUUID();

        await config.store.ensureMember(config.tenantId, { userId: viewer, role: "member", name: "구경꾼" });

        const asViewer: KernelConfig = { ...config, principal: { kind: "person", userId: viewer, role: "member", name: "구경꾼" } };

        expect(await setProjectCoordinator(projectId, agent(marketing.memberId), asViewer)).toBe("view-only");
    });
});

describe("코디네이터의 대화", () =>
{
    const project: Project = { id: "p", tenantId: "t", name: "p", createdAt: "2026-11-04T00:00:00.000Z", createdBy: "u", pinned: true, messages: [{ text: "고쳐 줘", threadId: "a", at: "2026-11-04T00:00:01.000Z" }], teamIds: ["팀"], originTeamId: "팀", coordinator: { type: "instance", instanceId: "팀장" }, invitees: [] };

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
