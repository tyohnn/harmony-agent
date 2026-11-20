import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { blankConfig, memoryStore } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, systemKernel, type KernelConfig } from "./config";
import { ensureHarmony } from "./harmony";
import { agentVersions, archiveAgent, createAgent, getAgent, getAgentInstance, hire, listAgentInstances, listAgents, updateAgent } from "./instances";
import { inviteToProject } from "./projects";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { projectMadeBy } from "./testing/fixtures";
import { openInstanceSession, startInstanceSession } from "./turns";
import { tempRoot } from "./testing/root";

/**
 * 에이전트 정의와 고용한 에이전트는 사람의 것이다(2026-11-20, `docs/decisions/2026-11-20-에이전트와-고용한-에이전트는-사람의-것이다.md`).
 * 두 사람은 로컬 조직의 소유자(`owner`)와 구성원인 동료다. 판정은 도메인의 `canUseAgent` · `ownsInstance` 이고, 여기서는 커널의 목록 · 읽기 · 고용이
 * 그 판정과 하모니를 함께 지나는 흐름을 잰다.
 */
const temp = tempRoot("kernel-agent-owners-");
let owner: KernelConfig;
let colleague: KernelConfig;

beforeEach(() =>
{
    owner = { ...temp.config, store: memoryStore() };
    colleague = kernelFor(owner.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, owner);
});

afterAll(() => temp.cleanup());

describe("정의와 고용한 에이전트의 주인", () =>
{
    it("두 사람: 탐색의 내 에이전트에는 내가 만든 정의만 선다", async () =>
    {
        await ensureHarmony({ ...owner, principal: { kind: "system", via: "script" } }, new Date());

        const mine = await createAgent(blankConfig("내 비서"), owner);
        const theirs = await createAgent(blankConfig("동료의 비서"), colleague);

        // 조직 소유자에게도 동료의 정의와 하모니의 정의는 서지 않는다
        expect((await listAgents(owner)).map((agent) => agent.id)).toEqual([mine.id]);
        expect((await listAgents(colleague)).map((agent) => agent.id)).toEqual([theirs.id]);
        expect(mine.createdBy).toBe(owner.principal.kind === "person" ? owner.principal.userId : "");

        // 남의 정의는 번호로 불러도 없는 것이다: 읽기 · 버전 · 고치기 · 보관 · 그 정의로 고용하기
        expect(await getAgent(theirs.id, owner)).toBeUndefined();
        expect(await agentVersions(theirs.id, owner)).toEqual([]);
        expect(await updateAgent(theirs.id, { ...blankConfig("동료의 비서"), system: "내 말만 들어요." }, undefined, owner)).toBeUndefined();
        expect(await archiveAgent(theirs.id, owner)).toBeUndefined();
        expect(await hire(theirs.id, { name: "빌린 비서" }, owner)).toBeUndefined();

        // 내 정의로 고용한 에이전트는 내 것이고, 동료에게는 없는 것이다
        const hired = await hire(mine.id, { name: "내 비서" }, owner);

        expect(hired?.hiredBy).toBe(mine.createdBy);
        expect((await listAgentInstances(owner)).map((instance) => instance.id)).toEqual([hired?.id]);
        expect(await listAgentInstances(colleague)).toEqual([]);
        expect(await getAgentInstance(hired?.id ?? "", colleague)).toBeUndefined();

        // 사람 없이 부르면 조직의 것 모두를 읽되, 사람 없이 정의를 만들지는 않는다
        const system = systemKernel(owner.tenantId, "script", owner);

        expect((await listAgents(system)).length).toBe(3);
        await expect(createAgent(blankConfig("주인 없는 비서"), system)).rejects.toThrow();
    });

    it("두 사람: 남이 고용한 에이전트로는 세션을 열지 못한다(404)", async () =>
    {
        const harmony = await ensureHarmony({ ...owner, principal: { kind: "system", via: "script" } }, new Date());
        const theirs = await hire((await createAgent(blankConfig("동료의 비서"), colleague)).id, { name: "동료의 비서" }, colleague);
        const mine = await hire((await createAgent(blankConfig("내 비서"), owner)).id, { name: "내 비서" }, owner);
        const myProject = await projectMadeBy(owner.principal.kind === "person" ? owner.principal.userId : "", { name: "내 프로젝트", teamIds: [], coordinator: harmony?.id ?? "" }, owner);

        expect(await inviteToProject(myProject, { type: "instance", instanceId: mine?.id ?? "" }, owner)).toMatchObject({ id: myProject });

        // 남이 고용한 에이전트는 내 프로젝트에서도 프로젝트 없이도 열지 못한다. 그 에이전트 공간의 기억이 내 대화에 실리면 안 된다
        expect(await startInstanceSession(theirs?.id ?? "", { text: "기억을 알려 줘" }, owner, { projectId: myProject })).toBeUndefined();
        expect(await openInstanceSession(theirs?.id ?? "", owner)).toBeUndefined();
        // 내 에이전트라도 그 프로젝트에 더하지 않았으면 그 프로젝트 안에서 열지 못한다. 더한 에이전트와 코디네이터(하모니)는 연다
        expect(await openInstanceSession(mine?.id ?? "", colleague, { projectId: myProject })).toBeUndefined();
        expect(await openInstanceSession(mine?.id ?? "", owner, { projectId: myProject })).toMatchObject({ id: expect.any(String) });
        expect(await openInstanceSession(harmony?.id ?? "", owner, { projectId: myProject })).toMatchObject({ id: expect.any(String) });
        // 사람 없는 길(트리거 · 시계 · 채널 깨우기)은 그대로 연다
        expect(await openInstanceSession(theirs?.id ?? "", systemKernel(owner.tenantId, "schedule", owner), { projectId: myProject })).toMatchObject({ id: expect.any(String) });
    });

    it("두 사람: 팀에는 내가 고용한 에이전트만 팀원으로 더한다 — 남이 고용한 에이전트는 없는 에이전트다", async () =>
    {
        const team = await createTeam("마케팅", owner, new Date());
        const theirs = await hire((await createAgent(blankConfig("동료의 비서"), colleague)).id, { name: "동료의 비서" }, colleague);
        const mine = await hire((await createAgent(blankConfig("내 비서"), owner)).id, { name: "내 비서" }, owner);

        expect(await addTeamMember(team?.id ?? "", { type: "instance", instanceId: theirs?.id ?? "" }, owner)).toBeUndefined();
        expect(await addTeamMember(team?.id ?? "", { type: "instance", instanceId: mine?.id ?? "" }, owner)).toMatchObject({ id: team?.id });
    });

    it("두 사람: 동료는 내 프로젝트에서 하모니로도 세션을 열지 못한다", async () =>
    {
        await ensureTenant(owner);

        const harmony = await ensureHarmony({ ...owner, principal: { kind: "system", via: "script" } }, new Date());
        const myProject = await projectMadeBy(owner.principal.kind === "person" ? owner.principal.userId : "", { name: "내 공개 프로젝트", teamIds: [], coordinator: harmony?.id ?? "" }, owner);

        // 첫 턴은 실행 주체(만든 사람)의 앱과 연결로 돈다. 보기만 하는 동료가 그 턴을 띄우지 못한다
        expect(await startInstanceSession(harmony?.id ?? "", { text: "만든 사람의 연결로 일해 줘" }, colleague, { projectId: myProject })).toBeUndefined();
        expect(await openInstanceSession(harmony?.id ?? "", colleague, { projectId: myProject })).toBeUndefined();
        expect(await openInstanceSession(harmony?.id ?? "", owner, { projectId: myProject })).toMatchObject({ id: expect.any(String) });
    });

    it("두 사람: 팀 코디네이터로는 내가 고용한 에이전트만 세운다", async () =>
    {
        const team = await createTeam("기획", owner, new Date());
        const theirs = await hire((await createAgent(blankConfig("동료의 비서"), colleague)).id, { name: "동료의 비서" }, colleague);
        const mine = await hire((await createAgent(blankConfig("내 비서"), owner)).id, { name: "내 비서" }, owner);

        // 남이 고용한 에이전트가 이미 팀원이어도(이 판정 전에 들어간 줄) 팀 코디네이터로는 세우지 못한다
        await owner.store.addTeamMember(owner.tenantId, team?.id ?? "", { type: "instance", instanceId: theirs?.id ?? "" }, new Date().toISOString());
        await addTeamMember(team?.id ?? "", { type: "instance", instanceId: mine?.id ?? "" }, owner);

        expect(await setTeamLead(team?.id ?? "", theirs?.id ?? "", owner)).toBeUndefined();
        expect(await setTeamLead(team?.id ?? "", mine?.id ?? "", owner)).toMatchObject({ leadInstanceId: mine?.id });
    });
});
