import { describe, expect, it } from "vitest";

import { archiveVerdict, teamRemovalVerdict } from "./coordinator-guard";
import type { Actor, AgentActor, ProjectStaffing, Team } from "./team";

/**
 * 코디네이터를 지키는 두 막기(2026-11-06, 사람의 결정). 코디네이터가 없는 채널이 생기지 않게, 코디네이터를 맡은 고용한 에이전트는 보관하지 못하고
 * 프로젝트를 연 팀은 그 프로젝트에서 빼지 못한다. 코디네이터를 다른 에이전트로 바꾸는 길은 그대로다.
 */
const at = "2026-11-06T00:00:00.000Z";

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

const project = (id: string, teamIds: ReadonlyArray<string>, coordinator: string): ProjectStaffing & { readonly id: string } => ({
    id,
    teamIds,
    originTeamId: teamIds[0] ?? "",
    coordinator: agent(coordinator),
    invitees: [],
});

const marketing = team("marketing", [user("민지"), agent("카피"), agent("마케팅팀장")], "마케팅팀장");
const design = team("design", [user("서준"), agent("그림"), agent("디자인팀장")], "디자인팀장");
const teams = [marketing, design];
const campaign = project("campaign", ["marketing", "design"], "카피");

describe("고용한 에이전트 보관", () =>
{
    it("팀 코디네이터(팀장)인 고용한 에이전트는 보관하지 못하고, 그 고용한 에이전트가 맡은 팀을 돌려준다", () =>
    {
        expect(archiveVerdict("마케팅팀장", teams, [campaign])).toEqual({ kind: "coordinating", channels: [{ kind: "team", teamId: "marketing" }] });
    });

    it("프로젝트의 코디네이터인 고용한 에이전트는 보관하지 못하고, 팀 코디네이터이기도 하면 팀과 프로젝트를 모두 돌려준다", () =>
    {
        const lead = project("launch", ["design"], "디자인팀장");

        expect(archiveVerdict("카피", teams, [campaign])).toEqual({ kind: "coordinating", channels: [{ kind: "project", projectId: "campaign" }] });
        expect(archiveVerdict("디자인팀장", teams, [campaign, lead])).toEqual({ kind: "coordinating", channels: [{ kind: "team", teamId: "design" }, { kind: "project", projectId: "launch" }] });
    });

    it("어느 채널의 코디네이터도 아닌 고용한 에이전트는 팀원이어도 보관할 수 있다", () =>
    {
        expect(archiveVerdict("그림", teams, [campaign])).toEqual({ kind: "allowed" });
    });
});

describe("프로젝트에서 팀 제거하기", () =>
{
    it("프로젝트를 연 팀은 그 프로젝트에서 빼지 못한다", () =>
    {
        expect(teamRemovalVerdict(campaign, "marketing")).toEqual({ kind: "origin_team" });
    });

    it("함께하는 팀은 뺄 수 있고, 함께하지 않는 팀은 뺄 것이 없다", () =>
    {
        expect(teamRemovalVerdict(campaign, "design")).toEqual({ kind: "allowed" });
        expect(teamRemovalVerdict(campaign, "research")).toEqual({ kind: "not_joined" });
    });
});
