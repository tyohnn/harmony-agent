import { describe, expect, it } from "vitest";

import { type Actor } from "@os-playground/org";
import { canCoordinate, isCoordinator, isParticipant, planProject, type ProjectStaffing, type Team } from "./team";

/**
 * 팀과 프로젝트의 참여. 프로젝트를 열 때의 팀 · 연 팀 · 진행 담당과, 누가 그 프로젝트에 참여했는지를 판정한다.
 */
const at = "2026-11-05T00:00:00.000Z";

const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

const team = (id: string, members: ReadonlyArray<Actor>, leadInstanceId?: string): Team => ({
    id,
    tenantId: "t",
    name: id,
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
    it("새 프로젝트는 연 팀을 참여한 팀의 맨 앞에 두고, 같은 팀을 두 번 적어도 한 번만 선다", () =>
    {
        expect(planProject({ teamIds: ["design", "marketing", "design"], originTeamId: "marketing" }, teams))
            .toMatchObject({ kind: "planned", teamIds: ["marketing", "design"], originTeamId: "marketing" });
        expect(planProject({ teamIds: [], originTeamId: "design" }, teams)).toMatchObject({ kind: "planned", teamIds: ["design"] });
    });

    it("진행 담당을 고르지 않으면 연 팀의 팀장 에이전트가 맡고, 연 팀에 팀장이 없으면 비워 둔다", () =>
    {
        expect(planProject({ teamIds: ["design"], originTeamId: "marketing" }, teams)).toMatchObject({ coordinator: agent("마케팅팀장") });
        expect(planProject({ teamIds: ["marketing"], originTeamId: "research" }, teams)).not.toHaveProperty("coordinator");
    });

    it("진행 담당은 참여한 팀의 팀원 가운데서 고르고, 팀 밖의 이를 고르면 열지 않는다. 팀 밖의 이는 연 뒤에 초대하고 바꾼다", () =>
    {
        expect(planProject({ teamIds: ["design"], originTeamId: "marketing", coordinator: user("서준") }, teams)).toMatchObject({ coordinator: user("서준") });
        expect(planProject({ teamIds: ["marketing"], originTeamId: "marketing", coordinator: agent("그림") }, teams)).toEqual({ kind: "outsider_coordinator" });
    });

    it("조직에 없는 팀으로는 프로젝트를 열지 못한다", () =>
    {
        expect(planProject({ teamIds: ["ghost"], originTeamId: "marketing" }, teams)).toEqual({ kind: "unknown_team", teamId: "ghost" });
        expect(planProject({ teamIds: [], originTeamId: "ghost" }, teams)).toEqual({ kind: "unknown_team", teamId: "ghost" });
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

    it("진행 담당은 팀 밖에서 왔어도 그 프로젝트에 참여한다", () =>
    {
        expect(isParticipant({ ...campaign, coordinator: user("하린") }, teams, user("하린"))).toBe(true);
    });

    it("팀이 없는 옛 프로젝트에는 초대한 이와 진행 담당만 참여한다", () =>
    {
        const legacy: ProjectStaffing = { teamIds: [], invitees: [] };

        expect(isParticipant(legacy, teams, user("민지"))).toBe(false);
        expect(isParticipant({ ...legacy, invitees: [{ ...user("민지"), invitedAt: at }] }, teams, user("민지"))).toBe(true);
    });

    it("진행 담당은 참여한 팀의 팀원이나 초대받은 이 가운데서만 바꿀 수 있다", () =>
    {
        expect(canCoordinate(campaign, teams, agent("디자인팀장"))).toBe(true);
        expect(canCoordinate(campaign, teams, agent("조사"))).toBe(true);
        expect(canCoordinate(campaign, teams, user("하린"))).toBe(false);
    });
});

describe("채널의 코디네이터", () =>
{
    const campaign: ProjectStaffing = { teamIds: ["marketing", "design"], originTeamId: "marketing", coordinator: agent("조사"), invitees: [] };

    it("팀장 에이전트와 프로젝트의 진행 담당이 코디네이터다. 팀 채널은 팀장이, 프로젝트 채널은 진행 담당이 맡는다", () =>
    {
        expect(isCoordinator(teams, [campaign], agent("디자인팀장"))).toBe(true);
        expect(isCoordinator(teams, [campaign], agent("조사"))).toBe(true);
        expect(isCoordinator([leaderless], [], agent("조사"))).toBe(false);
    });

    it("팀원 에이전트와 초대받은 이는 코디네이터가 아니다. 팀장이 없는 팀의 팀원도 같다", () =>
    {
        const invited: ProjectStaffing = { ...campaign, coordinator: user("민지"), invitees: [{ ...agent("그림"), invitedAt: at }] };

        expect(isCoordinator(teams, [invited], agent("카피"))).toBe(false);
        expect(isCoordinator(teams, [invited], agent("그림"))).toBe(false);
        expect(isCoordinator(teams, [invited], agent("조사"))).toBe(false);
    });
});
