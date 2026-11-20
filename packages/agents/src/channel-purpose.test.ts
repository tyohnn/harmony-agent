import { describe, expect, it } from "vitest";

import { canEditPurpose, PURPOSE_LIMIT, purposeFromCanvas, purposeVerdict } from "./channel-purpose";
import { systemPrincipal, type Principal } from "./identity";
import type { Roster } from "./team";

/**
 * 채널의 목적(2026-11-06). 팀 · 프로젝트에 적는 짧은 글이고, 걷은 캔버스의 자리를 맡는다.
 *
 * 조직: 소유자 · 민지(마케팅 팀원) · 준호(팀 밖의 사람), 고용한 에이전트 카피(마케팅 팀원). 마케팅은 공개 팀이고 가을 캠페인은 민지가 마케팅과 연 프로젝트다.
 */
const roster: Roster = {
    members: [{ userId: "owner", role: "owner" }, { userId: "minji", role: "member" }, { userId: "junho", role: "member" }],
    instanceIds: ["copy"],
    teams: [{
        id: "t1",
        tenantId: "org",
        name: "마케팅",
        slug: "마케팅",
        members: [{ type: "user", userId: "minji", joinedAt: "2026-11-01T00:00:00.000Z" }, { type: "instance", instanceId: "copy", joinedAt: "2026-11-01T00:00:00.000Z" }],
        visibility: "public",
        createdAt: "2026-11-01T00:00:00.000Z",
    }],
    projects: [{ id: "p1", createdBy: "minji", teamIds: ["t1"], originTeamId: "t1", coordinator: { type: "instance", instanceId: "copy" }, invitees: [], visibility: "public" }],
};

const person = (userId: string): Principal => ({ kind: "person", userId, role: userId === "owner" ? "owner" : "member", name: userId });

describe("목적의 글", () =>
{
    it("목적은 앞뒤 빈칸을 걷고 200자까지 받으며, 넘으면 상한과 함께 거절한다", () =>
    {
        expect(purposeVerdict("  20대 캠퍼에게 가을 캠핑을 알린다 \n")).toEqual({ kind: "fits", purpose: "20대 캠퍼에게 가을 캠핑을 알린다" });
        expect(purposeVerdict("가".repeat(PURPOSE_LIMIT))).toEqual({ kind: "fits", purpose: "가".repeat(PURPOSE_LIMIT) });
        expect(purposeVerdict("가".repeat(PURPOSE_LIMIT + 1))).toEqual({ kind: "too_long", limit: 200, length: 201 });
    });

    it("빈 목적은 비운 것으로 받는다", () =>
    {
        expect(purposeVerdict("   ")).toEqual({ kind: "fits", purpose: "" });
    });
});

describe("누가 목적을 고치나", () =>
{
    it("팀 채널의 목적은 그 채널의 구성원과 조직의 소유자가 고치고, 볼 수만 있는 사람과 조직 밖의 이는 고치지 못한다", () =>
    {
        const team = { kind: "team", teamId: "t1" } as const;

        expect([person("minji"), person("owner"), person("junho"), person("stranger")].map((principal) => canEditPurpose(principal, team, roster))).toEqual([true, true, false, false]);
    });

    it("프로젝트 채널의 목적 · 계획 · 코디네이터는 만든 사람만 고치고, 참여한 팀의 사람과 조직의 소유자도 고치지 못한다", () =>
    {
        const project = { kind: "project", projectId: "p1" } as const;
        const joined: Roster = { ...roster, projects: roster.projects.map((each) => ({ ...each, createdBy: "junho" })) };

        expect([person("minji"), person("owner"), person("junho")].map((principal) => canEditPurpose(principal, project, roster))).toEqual([true, false, false]);
        // 팀 밖에서 만든 사람이어도 만든 사람이 고친다. 참여한 팀의 사람은 읽기만 한다
        expect([person("junho"), person("minji")].map((principal) => canEditPurpose(principal, project, joined))).toEqual([true, false]);
    });

    it("시스템은 명부에 있는 채널의 목적을 고치고, 없는 채널은 고치지 못한다", () =>
    {
        const system = systemPrincipal("channel");

        expect(canEditPurpose(system, { kind: "team", teamId: "t1" }, roster)).toBe(true);
        expect(canEditPurpose(system, { kind: "team", teamId: "gone" }, roster)).toBe(false);
    });
});

describe("지난 캔버스에서 옮기기", () =>
{
    it("지난 캔버스의 첫 단락을 목적으로 옮긴다. 머리표(#)를 걷고 줄을 한 줄로 이으며, 넘치면 200자에서 자르고 …를 붙인다", () =>
    {
        expect(purposeFromCanvas("\n# 가을 캠페인\n목표: 20대 캠퍼\n\n## 일정\n- 11월 첫 주")).toBe("가을 캠페인 목표: 20대 캠퍼");

        const long = purposeFromCanvas(`# ${"가".repeat(300)}`);

        expect([...long]).toHaveLength(PURPOSE_LIMIT);
        expect(long.endsWith("…")).toBe(true);
    });

    it("지난 캔버스가 비었거나 빈 줄뿐이면 옮길 목적이 없다(빈 글)", () =>
    {
        expect(purposeFromCanvas("")).toBe("");
        expect(purposeFromCanvas("\n  \n\n")).toBe("");
    });
});
