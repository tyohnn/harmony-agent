import { describe, expect, it } from "vitest";

import type { Principal } from "./identity";
import { mentionCandidatesOf, type CandidateDeployment, type CandidateInput } from "./mention-candidates";
import type { Actor, Roster } from "./roster";

/**
 * 채널 입력칸의 `@` 후보.
 *
 * 명부: 민지 · 서준 · 지우가 조직의 사람이다. 캠페인 프로젝트(공개)는 민지가 만들었고 서준과 고용한 에이전트 카피를 더했으며 카피가 코디네이터다.
 * 기밀 프로젝트(비공개)는 민지만 있다. 조직에는 카피 말고도 리서처(활성) · 옛봇(보관) · 하모니(운영이 관리)가 있다. 팀은 2026-11-20 에 걷었다.
 */
const at = "2026-11-09T00:00:00.000Z";

const user = (userId: string): Actor => ({ type: "user", userId });

const campaign = { id: "campaign", createdBy: "minji", coordinator: { type: "instance", instanceId: "copy" }, invitees: [user("minji"), user("seojun")].map((member) => ({ ...member, invitedAt: at })) } as const;
const hush = { id: "hush", createdBy: "minji", coordinator: { type: "instance", instanceId: "harmony" }, invitees: [{ ...user("minji"), invitedAt: at }], visibility: "private" } as const;

const roster: Roster = {
    members: [{ userId: "minji", role: "member" }, { userId: "seojun", role: "member" }, { userId: "jiwoo", role: "member" }],
    instanceIds: ["copy", "researcher", "old", "harmony"],
    projects: [campaign, hush],
};

const deployment = (instanceId: string, name: string, extra: Partial<CandidateDeployment> = {}): CandidateDeployment => ({ instanceId, name, status: "active", managed: false, ...extra });

const deployments = [
    deployment("copy", "카피"),
    deployment("researcher", "리서처"),
    deployment("old", "옛봇", { status: "archived" }),
    deployment("harmony", "하모니", { managed: true }),
];

const people = [{ userId: "minji", name: "민지" }, { userId: "seojun", name: "서준" }, { userId: "jiwoo", name: "지우" }];

const person = (userId: string): Principal => ({ kind: "person", userId, role: "member", name: userId });

const input = (principal: Principal, project: typeof campaign | typeof hush): CandidateInput => ({
    principal,
    channel: { kind: "project", projectId: project.id },
    roster,
    people,
    deployments,
    project,
});

describe("채널 입력칸의 @ 후보", () =>
{
    it("프로젝트 채널은 참여한 이만 후보로 낸다: 구성원 에이전트 → 구성원 사람 차례이고 채널에 없는 에이전트는 내지 않는다", () =>
    {
        expect(mentionCandidatesOf(input(person("minji"), campaign))).toEqual([
            { kind: "agent", id: "copy", name: "카피", inChannel: true },
            { kind: "person", id: "seojun", name: "서준", inChannel: true },
        ]);
    });

    it("호출하는 사람 자신은 후보에 서지 않는다", () =>
    {
        expect(mentionCandidatesOf(input(person("seojun"), campaign)).map((candidate) => candidate.id)).not.toContain("seojun");
    });

    it("보관한 에이전트와 운영이 관리하는 에이전트, 프로젝트에 없는 에이전트는 서지 않는다", () =>
    {
        const ids = mentionCandidatesOf(input(person("minji"), campaign)).map((candidate) => candidate.id);

        expect(ids).not.toContain("old");
        expect(ids).not.toContain("researcher");
    });

    it("비공개 채널의 후보에는 구성원이 아닌 사람이 서지 않는다", () =>
    {
        expect(mentionCandidatesOf(input(person("minji"), hush)).filter((candidate) => candidate.kind === "person")).toEqual([]);
    });
});
