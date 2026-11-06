import { describe, expect, it } from "vitest";

import { canManageSkill, currentVersionOf, decideRefusal, decideVerdict, skillIssue, skillIssueText, statusOfNew, validSkillName } from "./skill";
import type { Actor, Roster } from "./team";

/**
 * 독립 스킬(2026-11-06, 사람의 결정). 판이 쌓이는 조직의 객체이고, 에이전트는 새 판을 제안만 하고 사람이 승인한다.
 */
const user = (userId: string): Actor => ({ type: "user", userId });
const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

const roster: Roster = {
    members: [{ userId: "주인", role: "owner" }, { userId: "민지", role: "member" }, { userId: "서준", role: "member" }],
    instanceIds: ["카피"],
    teams: [],
    projects: [],
};

const body = (name: string, description = "한국어 커밋 메시지를 쓴다"): string => `---\nname: ${name}\ndescription: ${description}\n---\n\n본문\n`;

describe("스킬의 이름", () =>
{
    it("소문자 · 숫자 · 하이픈으로 64자까지 받는다", () =>
    {
        expect(validSkillName("korean-commit-messages")).toBe(true);
        expect(validSkillName("a1")).toBe(true);
        expect(validSkillName("a".repeat(64))).toBe(true);
        expect(validSkillName("a".repeat(65))).toBe(false);
    });

    it("대문자 · 공백 · 콜론 · 앞뒤 하이픈은 받지 않는다. 콜론은 앱의 스킬이 쓴다", () =>
    {
        for (const bad of ["Korean", "a b", "app:skill", "-a", "a-", "a--b", ""])
        {
            expect(validSkillName(bad)).toBe(false);
        }
    });
});

describe("SKILL.md", () =>
{
    it("name 과 description 을 가진 글이면 선다", () =>
    {
        expect(skillIssue("commit", body("commit"))).toBeUndefined();
    });

    it("frontmatter 가 없으면 받지 않는다", () =>
    {
        expect(skillIssue("commit", "그냥 글")).toEqual({ kind: "no_frontmatter" });
    });

    it("frontmatter 의 name 이 스킬 이름과 다르면 받지 않고 적힌 이름을 알려 준다", () =>
    {
        expect(skillIssue("commit", body("other"))).toEqual({ kind: "name_mismatch", found: "other" });
        expect(skillIssue("commit", "---\ndescription: 설명\n---\n")).toEqual({ kind: "name_mismatch", found: undefined });
    });

    it("description 이 없거나 1024자를 넘으면 받지 않는다", () =>
    {
        expect(skillIssue("commit", "---\nname: commit\n---\n")).toEqual({ kind: "no_description" });
        expect(skillIssue("commit", body("commit", "가".repeat(1025)))).toEqual({ kind: "description_too_long", limit: 1024 });
        expect(skillIssue("commit", body("commit", "가".repeat(1024)))).toBeUndefined();
    });

    it("100KB 를 넘으면 받지 않는다. 글자가 아니라 바이트로 센다", () =>
    {
        expect(skillIssue("commit", `${body("commit")}${"가".repeat(34_000)}`)).toEqual({ kind: "too_large", limit: 100_000 });
    });

    it("이름이 틀리면 본문을 보기 전에 이름부터 막는다", () =>
    {
        expect(skillIssue("Bad Name", body("Bad Name"))).toEqual({ kind: "bad_name" });
    });

    it("받지 않는 까닭은 해요체의 글로 답한다", () =>
    {
        expect(skillIssueText({ kind: "name_mismatch", found: "other" })).toBe("SKILL.md 의 name(other)이 스킬 이름과 달라요.");
        expect(skillIssueText({ kind: "no_frontmatter" })).toContain("맨 앞");
    });
});

describe("판", () =>
{
    it("사람이 올린 판은 곧바로 승인한 판이고, 에이전트가 올린 판은 제안이다", () =>
    {
        expect(statusOfNew(user("민지"))).toBe("approved");
        expect(statusOfNew(agent("카피"))).toBe("proposed");
    });

    it("지금 판은 승인한 판 가운데 가장 높은 번호다. 제안과 거절은 세지 않는다", () =>
    {
        expect(currentVersionOf([])).toBeUndefined();
        expect(currentVersionOf([{ version: 1, status: "proposed" }])).toBeUndefined();
        expect(currentVersionOf([{ version: 1, status: "approved" }, { version: 2, status: "proposed" }, { version: 3, status: "rejected" }])).toBe(1);
        expect(currentVersionOf([{ version: 1, status: "approved" }, { version: 2, status: "rejected" }, { version: 3, status: "approved" }])).toBe(3);
    });
});

describe("제안을 정하는 사람", () =>
{
    const skill = { createdBy: "민지", archived: false };
    const proposal = { status: "proposed" as const };

    it("스킬을 만든 사람과 조직 소유자가 정한다", () =>
    {
        expect(decideVerdict(roster, user("민지"), skill, proposal)).toEqual({ kind: "allowed" });
        expect(decideVerdict(roster, user("주인"), skill, proposal)).toEqual({ kind: "allowed" });
    });

    it("다른 구성원은 정하지 못한다", () =>
    {
        expect(decideVerdict(roster, user("서준"), skill, proposal)).toEqual({ kind: "not_allowed" });
    });

    it("에이전트는 제안을 정하지 못한다. 자기가 낸 제안도 그렇다", () =>
    {
        expect(decideVerdict(roster, agent("카피"), skill, proposal)).toEqual({ kind: "agent_actor" });
    });

    it("조직에서 빠진 사람은 스킬을 만든 사람이어도 정하지 못한다", () =>
    {
        expect(decideVerdict(roster, user("떠난"), { createdBy: "떠난", archived: false }, proposal)).toEqual({ kind: "not_allowed" });
        expect(canManageSkill(roster, user("떠난"), { createdBy: "떠난" })).toBe(false);
    });

    it("이미 정한 제안과 보관한 스킬의 제안은 정하지 못한다", () =>
    {
        expect(decideVerdict(roster, user("민지"), skill, { status: "approved" })).toEqual({ kind: "not_proposed" });
        expect(decideVerdict(roster, user("민지"), skill, { status: "rejected" })).toEqual({ kind: "not_proposed" });
        expect(decideVerdict(roster, user("민지"), { createdBy: "민지", archived: true }, proposal)).toEqual({ kind: "archived" });
    });

    it("거절은 해요체의 글로 답한다", () =>
    {
        expect(decideRefusal({ kind: "allowed" })).toBeUndefined();
        expect(decideRefusal({ kind: "agent_actor" })).toBe("제안은 사람만 승인하거나 거절할 수 있어요.");
    });
});
