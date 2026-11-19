import { describe, expect, it } from "vitest";

import { canCoordinate, isCoordinator, isParticipant, pickCoordinator, planProject, teamRemoval, type Actor, type AgentActor, type ProjectStaffing, type Team } from "./team";

/**
 * 팀과 프로젝트의 참여. 프로젝트를 열 때의 팀 · 연 팀 · 코디네이터와, 누가 그 프로젝트에 참여했는지를 판정한다.
 */
const at = "2026-11-05T00:00:00.000Z";

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): AgentActor => ({ type: "instance", instanceId });

const team = (id: string, members: ReadonlyArray<Actor>, leadInstanceId?: string): Team => ({
    id,
    tenantId: "t",
    name: id,
    slug: id,
    createdAt: at,
    members: members.map((member) => ({ ...member, joinedAt: at })),
    ...(leadInstanceId === undefined ? {} : { leadInstanceId }),
});

const marketing = team("marketing", [user("민지"), agent("카피"), agent("마케팅팀장")], "마케팅팀장");
const design = team("design", [user("서준"), agent("그림"), agent("디자인팀장")], "디자인팀장");
const leaderless = team("research", [user("하린"), agent("조사")]);
const teams = [marketing, design, leaderless];

describe("프로젝트 열기", () =>
{
    const harmony = "하모니";

    it("새 프로젝트는 연 팀을 참여한 팀의 맨 앞에 두고, 같은 팀을 두 번 적어도 한 번만 선다", () =>
    {
        expect(planProject({ teamIds: ["marketing", "design", "marketing"], originTeamId: "marketing" }, teams, harmony))
            .toMatchObject({ kind: "planned", teamIds: ["marketing", "design"], originTeamId: "marketing" });
        expect(planProject({ teamIds: [], originTeamId: "design" }, teams, harmony)).toMatchObject({ kind: "planned", teamIds: ["design"] });
    });

    it("프로젝트의 코디네이터는 늘 그 조직의 하모니다. 팀과 함께 열어도 팀장이 아니라 하모니가 맡고, 팀장이 없는 팀이나 팀 없이 열어도 하모니가 맡는다(2026-11-17)", () =>
    {
        expect(planProject({ teamIds: ["design"], originTeamId: "marketing" }, teams, harmony)).toMatchObject({ kind: "planned", coordinator: agent(harmony) });
        expect(planProject({ teamIds: [], originTeamId: "research" }, teams, harmony)).toMatchObject({ kind: "planned", coordinator: agent(harmony) });
        expect(planProject({ teamIds: [] }, teams, harmony)).toEqual({ kind: "planned", teamIds: [], coordinator: agent(harmony) });
    });

    it("코디네이터를 따로 넘기면 에이전트든 사람이든 열지 않는다(coordinator_fixed)", () =>
    {
        expect(planProject({ teamIds: [], coordinator: agent("그림") }, teams, harmony)).toEqual({ kind: "coordinator_fixed" });
        expect(planProject({ teamIds: ["marketing"], originTeamId: "marketing", coordinator: user("민지") }, teams, harmony)).toEqual({ kind: "coordinator_fixed" });
    });

    it("하모니가 없는 조직이면 열지 않는다(no_coordinator)", () =>
    {
        expect(planProject({ teamIds: [] }, teams, undefined)).toEqual({ kind: "no_coordinator" });
    });

    it("없는 팀이 하나라도 섞이면 열지 않는다", () =>
    {
        expect(planProject({ teamIds: ["ghost"], originTeamId: "marketing" }, teams, harmony)).toEqual({ kind: "unknown_team", teamId: "ghost" });
        expect(planProject({ teamIds: [], originTeamId: "ghost" }, teams, harmony)).toEqual({ kind: "unknown_team", teamId: "ghost" });
    });
});

describe("프로젝트의 참여자", () =>
{
    const campaign: ProjectStaffing = { teamIds: ["marketing", "design"], originTeamId: "marketing", coordinator: agent("마케팅팀장"), invitees: [{ ...agent("조사"), invitedAt: at }] };

    it("참여한 모든 팀의 팀원과 따로 초대한 이가 프로젝트에 참여한다. 연 팀만의 프로젝트가 아니다", () =>
    {
        expect(isParticipant(campaign, teams, user("민지"))).toBe(true);
        expect(isParticipant(campaign, teams, agent("그림"))).toBe(true);
        expect(isParticipant(campaign, teams, agent("조사"))).toBe(true);
        expect(isParticipant(campaign, teams, user("하린"))).toBe(false);
    });

    it("코디네이터는 팀 밖에서 왔어도 그 프로젝트에 참여한다", () =>
    {
        expect(isParticipant({ ...campaign, coordinator: agent("조사"), invitees: [] }, teams, agent("조사"))).toBe(true);
    });

    it("코디네이터는 참여한 팀의 에이전트나 초대받은 에이전트 가운데서만 바꿀 수 있다", () =>
    {
        expect(canCoordinate(campaign, teams, agent("디자인팀장"))).toBe(true);
        expect(canCoordinate(campaign, teams, agent("조사"))).toBe(true);
        expect(pickCoordinator(campaign, teams, agent("그림"))).toEqual({ kind: "picked", coordinator: agent("그림") });
        expect(pickCoordinator({ ...campaign, invitees: [] }, teams, agent("조사"))).toEqual({ kind: "outsider_coordinator" });
    });

    it("사람으로는 코디네이터를 바꾸지 못한다. 참여한 팀의 팀원이나 초대받은 사람이어도 같다", () =>
    {
        const withPerson: ProjectStaffing = { ...campaign, invitees: [{ ...user("하린"), invitedAt: at }] };

        expect(canCoordinate(withPerson, teams, user("민지"))).toBe(false);
        expect(canCoordinate(withPerson, teams, user("하린"))).toBe(false);
        expect(pickCoordinator(withPerson, teams, user("민지"))).toEqual({ kind: "human_coordinator" });
        expect(pickCoordinator(withPerson, teams, user("하린"))).toEqual({ kind: "human_coordinator" });
    });
});

describe("채널의 코디네이터", () =>
{
    const campaign: ProjectStaffing = { teamIds: ["marketing", "design"], originTeamId: "marketing", coordinator: agent("조사"), invitees: [] };

    it("팀장 에이전트와 프로젝트의 코디네이터 에이전트가 코디네이터다. 팀 채널은 팀장이, 프로젝트 채널은 프로젝트의 코디네이터가 맡는다", () =>
    {
        expect(isCoordinator(teams, [campaign], agent("디자인팀장"))).toBe(true);
        expect(isCoordinator(teams, [campaign], agent("조사"))).toBe(true);
        expect(isCoordinator([leaderless], [], agent("조사"))).toBe(false);
    });

    it("팀원 에이전트와 초대받은 이는 코디네이터가 아니다. 팀장이 없는 팀의 팀원도 같다", () =>
    {
        const invited: ProjectStaffing = { ...campaign, coordinator: agent("디자인팀장"), invitees: [{ ...agent("그림"), invitedAt: at }] };

        expect(isCoordinator(teams, [invited], agent("카피"))).toBe(false);
        expect(isCoordinator(teams, [invited], agent("그림"))).toBe(false);
        expect(isCoordinator(teams, [invited], agent("조사"))).toBe(false);
    });
});

describe("「전체」 팀에서 제거하기", () =>
{
    it("「전체」 팀의 사람은 빼지 못하고(everyone), 「전체」 팀의 에이전트와 다른 팀의 사람은 뺀다", () =>
    {
        const person: Actor = { type: "user", userId: "u" };
        const agent: Actor = { type: "instance", instanceId: "i" };

        expect(teamRemoval({ everyone: true }, person)).toEqual({ kind: "everyone" });
        expect(teamRemoval({ everyone: true }, agent)).toEqual({ kind: "ok" });
        expect(teamRemoval({}, person)).toEqual({ kind: "ok" });
    });

    it("「전체」 팀의 하모니는 빼지 못한다(managed). 다른 팀이면 관리하는 에이전트여도 판정이 막지 않는다 — 다른 팀에는 하모니가 처음부터 서지 못한다", () =>
    {
        const harmony: Actor = { type: "instance", instanceId: "h" };

        expect(teamRemoval({ everyone: true }, harmony, true)).toEqual({ kind: "managed" });
        expect(teamRemoval({}, harmony, true)).toEqual({ kind: "ok" });
    });
});
