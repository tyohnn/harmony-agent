import { describe, expect, it } from "vitest";

import { canManageSkill, compareSkillFiles, currentVersionOf, decideRefusal, decideVerdict, filesOfVersion, SKILL_FOLDER_LIMIT, skillFolderIssue, skillIssue, skillIssueText, statusOfNew, validSkillName, validSkillPath } from "./skill";
import type { Actor, Roster } from "./team";

/**
 * 독립 스킬(2026-11-06, 사람의 결정). 버전이 쌓이는 조직의 객체이고, 에이전트는 새 버전을 제안만 하고 사람이 승인한다.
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
    it("name 과 description 을 가진 텍스트면 선다", () =>
    {
        expect(skillIssue("commit", body("commit"))).toBeUndefined();
    });

    it("frontmatter 가 없으면 받지 않는다", () =>
    {
        expect(skillIssue("commit", "그냥 텍스트")).toEqual({ kind: "no_frontmatter" });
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

    it("받지 않는 이유는 해요체 문구로 답한다", () =>
    {
        expect(skillIssueText({ kind: "name_mismatch", found: "other" })).toBe("SKILL.md 의 name(other)이 스킬 이름과 달라요.");
        expect(skillIssueText({ kind: "no_frontmatter" })).toContain("맨 앞");
    });
});

describe("스킬 폴더", () =>
{
    const entry = (size = 10) => ({ path: "SKILL.md", size });

    it("루트에 SKILL.md 가 있고 그 텍스트가 서면 받는다. 하위 폴더의 파일도 받는다", () =>
    {
        expect(skillFolderIssue("commit", [entry(), { path: "scripts/run.sh", size: 20 }, { path: "reference/a b.md", size: 5 }], body("commit"))).toBeUndefined();
    });

    it("루트에 SKILL.md 가 없으면 받지 않는다. 하위 폴더의 SKILL.md 는 세지 않는다", () =>
    {
        expect(skillFolderIssue("commit", [{ path: "docs/SKILL.md", size: 10 }], body("commit"))).toEqual({ kind: "no_entry" });
    });

    it("폴더 밖을 가리키거나 빈 칸 · 역슬래시 · 제어 문자가 있는 경로는 받지 않는다", () =>
    {
        for (const bad of ["../x", "a/../b", "/abs", "a//b", "./a", "a\\b", "a\u0000b", "", "a/"])
        {
            expect(validSkillPath(bad)).toBe(false);
        }

        expect(validSkillPath(".hidden/config")).toBe(true);
        expect(skillFolderIssue("commit", [entry(), { path: "../evil", size: 1 }], body("commit"))).toEqual({ kind: "bad_path", path: "../evil" });
    });

    it("같은 경로(대소문자만 다른 경로도)가 둘이거나 파일과 같은 이름의 폴더가 있으면 받지 않는다", () =>
    {
        expect(skillFolderIssue("commit", [entry(), entry()], body("commit"))).toEqual({ kind: "duplicate_path", path: "SKILL.md" });
        expect(skillFolderIssue("commit", [entry(), { path: "Skill.md", size: 1 }], body("commit"))).toEqual({ kind: "duplicate_path", path: "Skill.md" });
        expect(skillFolderIssue("commit", [entry(), { path: "x", size: 1 }, { path: "X/y", size: 1 }], body("commit"))).toEqual({ kind: "path_clash", path: "X/y" });
    });

    it("파일이 500개를 넘거나 바이트 합이 4MB 를 넘으면 받지 않는다", () =>
    {
        const many = Array.from({ length: 500 }, (_, index) => ({ path: `f/${index}.md`, size: 1 }));

        expect(skillFolderIssue("commit", [entry(), ...many], body("commit"))).toEqual({ kind: "too_many_files", limit: 500 });
        expect(skillFolderIssue("commit", [entry(SKILL_FOLDER_LIMIT), { path: "a", size: 1 }], body("commit"))).toEqual({ kind: "folder_too_large", limit: SKILL_FOLDER_LIMIT });
    });

    it("SKILL.md 의 텍스트는 한 파일일 때와 같은 규칙으로 검사한다", () =>
    {
        expect(skillFolderIssue("commit", [entry()], body("other"))).toEqual({ kind: "name_mismatch", found: "other" });
        expect(skillIssueText({ kind: "no_entry" })).toContain("SKILL.md");
    });

    it("폴더를 받기 전에 올린 버전은 SKILL.md 하나로 읽는다", () =>
    {
        const single = { path: "SKILL.md", size: 3, sha256: "h", mediaType: "text/markdown" };

        expect(filesOfVersion({ files: [], content: "본문" }, () => single)).toEqual([single]);
        expect(filesOfVersion({ files: [single, { ...single, path: "b" }], content: "본문" }, () => single)).toHaveLength(2);
    });

    it("두 버전의 파일을 경로마다 더함 · 바뀜 · 지움 · 같음으로 비교한다", () =>
    {
        expect(compareSkillFiles([{ path: "SKILL.md", sha256: "1" }, { path: "a", sha256: "2" }, { path: "b", sha256: "3" }], [{ path: "SKILL.md", sha256: "1" }, { path: "a", sha256: "9" }, { path: "c", sha256: "4" }])).toEqual([
            { path: "SKILL.md", change: "same" },
            { path: "a", change: "changed" },
            { path: "b", change: "removed" },
            { path: "c", change: "added" },
        ]);
        expect(compareSkillFiles(undefined, [{ path: "SKILL.md", sha256: "1" }])).toEqual([{ path: "SKILL.md", change: "added" }]);
    });
});

describe("버전", () =>
{
    it("사람이 올린 버전은 곧바로 승인한 버전이고, 에이전트가 올린 버전은 제안이다", () =>
    {
        expect(statusOfNew(user("민지"))).toBe("approved");
        expect(statusOfNew(agent("카피"))).toBe("proposed");
    });

    it("지금 버전은 승인한 버전 가운데 가장 높은 번호다. 제안과 거절은 세지 않는다", () =>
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

    it("거절은 해요체 문구로 답한다", () =>
    {
        expect(decideRefusal({ kind: "allowed" })).toBeUndefined();
        expect(decideRefusal({ kind: "agent_actor" })).toBe("제안은 사람만 승인하거나 거절할 수 있어요.");
    });
});
