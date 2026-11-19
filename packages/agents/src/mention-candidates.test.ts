import { describe, expect, it } from "vitest";

import type { Principal } from "./identity";
import { mentionCandidatesOf, type CandidateDeployment, type CandidateInput } from "./mention-candidates";
import type { Actor, Roster, Team } from "./team";

/**
 * 채널 입력칸의 `@` 후보.
 *
 * 명부: 민지 · 서준 · 삭제하가 조직의 사람이다. 마케팅 팀(공개)에는 민지 · 서준과 고용한 에이전트 카피가, 기밀 팀(비공개)에는 민지만 있다. 조직에는
 * 카피 말고도 리서처(활성) · 옛봇(보관) · 하모니(운영이 관리)가 있다. 캠페인 프로젝트는 마케팅 팀이 참여하고 카피가 코디네이터다.
 */
const at = "2026-11-09T00:00:00.000Z";

const user = (userId: string): Actor => ({ type: "user", userId });

const team = (id: string, members: ReadonlyArray<Actor>, visibility?: Team["visibility"]): Team => ({
    id,
    tenantId: "t",
    name: id,
    slug: id,
    createdAt: at,
    members: members.map((member) => ({ ...member, joinedAt: at })),
    ...(visibility === undefined ? {} : { visibility }),
});

const campaign = { id: "campaign", createdBy: "minji", teamIds: ["marketing"], coordinator: { type: "instance", instanceId: "copy" }, invitees: [] } as const;

const roster: Roster = {
    members: [{ userId: "minji", role: "member" }, { userId: "seojun", role: "member" }, { userId: "jiwoo", role: "member" }],
    instanceIds: ["copy", "researcher", "old", "harmony"],
    teams: [
        team("marketing", [user("minji"), user("seojun"), { type: "instance", instanceId: "copy" }]),
        team("secret", [user("minji")], "private"),
    ],
    projects: [campaign],
};

const deployment = (instanceId: string, name: string, extra: Partial<CandidateDeployment> = {}): CandidateDeployment => ({ instanceId, name, status: "active", managed: false, ...extra });

const deployments = [
    deployment("copy", "카피"),
    deployment("researcher", "리서처"),
    deployment("old", "옛봇", { status: "archived" }),
    deployment("harmony", "하모니", { managed: true }),
];

const people = [{ userId: "minji", name: "민지" }, { userId: "seojun", name: "서준" }, { userId: "jiwoo", name: "삭제하" }];

const person = (userId: string): Principal => ({ kind: "person", userId, role: "member", name: userId });

const input = (principal: Principal, channel: CandidateInput["channel"]): CandidateInput => ({
    principal,
    channel,
    roster,
    people,
    deployments,
    ...(channel.kind === "project" ? { project: campaign } : {}),
});

const marketing = { kind: "team", teamId: "marketing" } as const;

describe("채널 입력칸의 @ 후보", () =>
{
    it("팀 채널의 후보는 구성원 에이전트 · 구성원 사람 · 채널에 없는 조직의 에이전트 차례로 선다", () =>
    {
        expect(mentionCandidatesOf(input(person("minji"), marketing))).toEqual([
            { kind: "agent", id: "copy", name: "카피", inChannel: true },
            { kind: "person", id: "seojun", name: "서준", inChannel: true },
            { kind: "agent", id: "researcher", name: "리서처", inChannel: false },
        ]);
    });

    it("호출하는 사람 자신은 후보에 서지 않는다", () =>
    {
        expect(mentionCandidatesOf(input(person("seojun"), marketing)).map((candidate) => candidate.id)).not.toContain("seojun");
    });

    it("보관한 에이전트와 운영이 관리하는 에이전트는 채널에 없는 후보에도 서지 않는다", () =>
    {
        const ids = mentionCandidatesOf(input(person("minji"), marketing)).map((candidate) => candidate.id);

        expect(ids).not.toContain("old");
        expect(ids).not.toContain("harmony");
    });

    it("채널의 구성원이 아닌 사람에게는 채널에 없는 에이전트를 내지 않는다", () =>
    {
        expect(mentionCandidatesOf(input(person("jiwoo"), marketing)).filter((candidate) => !candidate.inChannel)).toEqual([]);
    });

    it("비공개 채널의 후보에는 구성원이 아닌 사람이 서지 않는다", () =>
    {
        const secret = { kind: "team", teamId: "secret" } as const;

        expect(mentionCandidatesOf(input(person("minji"), secret)).filter((candidate) => candidate.kind === "person")).toEqual([]);
    });

    it("프로젝트 채널은 참여한 이만 후보로 내고 채널에 없는 에이전트를 내지 않는다", () =>
    {
        expect(mentionCandidatesOf(input(person("minji"), { kind: "project", projectId: "campaign" }))).toEqual([
            { kind: "agent", id: "copy", name: "카피", inChannel: true },
            { kind: "person", id: "seojun", name: "서준", inChannel: true },
        ]);
    });
});
