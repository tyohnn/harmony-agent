import { describe, expect, it } from "vitest";

import { cleanPath, DEFAULT_DESCRIPTION, descriptionOf, nextFilePath, pathProblem, skillTemplate, splitSkillText, toolUse, versionOption, withDescription, withName } from "./skillText";

describe("스킬 텍스트 규칙", () =>
{
    it("앞머리의 이름과 설명을 읽고 본문을 나눈다", () =>
    {
        const text = splitSkillText("---\nname: korean-commit\ndescription: 한국어 커밋을 쓴다\n---\n\n본문\n");

        expect(text.fields.get("name")).toBe("korean-commit");
        expect(text.fields.get("description")).toBe("한국어 커밋을 쓴다");
        expect(text.body).toBe("본문\n");
    });

    it("앞머리가 없으면 텍스트 전체가 본문이다", () =>
    {
        expect(splitSkillText("그냥 텍스트")).toEqual({ fields: new Map(), body: "그냥 텍스트", framed: false });
    });

    it("설명 칸의 텍스트가 앞머리의 description 으로 들어가고 본문은 그대로다", () =>
    {
        const text = withDescription(skillTemplate("a", ""), "커밋을 쓴다");

        expect(splitSkillText(text).fields.get("description")).toBe("커밋을 쓴다");
        expect(splitSkillText(text).body).toContain("여기에 스킬이 알려 줄 내용");
    });

    it("설명을 비우면 예시 텍스트로 돌아가고 설명 칸에는 빈 텍스트가 보인다", () =>
    {
        const text = withDescription(skillTemplate("a", "무언가"), "");

        expect(splitSkillText(text).fields.get("description")).toBe(DEFAULT_DESCRIPTION);
        expect(descriptionOf(text)).toBe("");
    });

    it("이름이 바뀌면 앞머리의 name 만 바뀐다", () =>
    {
        const text = withName(skillTemplate("a", "설명"), "b");

        expect(splitSkillText(text).fields.get("name")).toBe("b");
        expect(descriptionOf(text)).toBe("설명");
    });

    it("앞머리가 없는 텍스트에 설명을 넣으면 앞머리를 세운다", () =>
    {
        expect(withDescription("본문", "설명")).toBe("---\ndescription: 설명\n---\n\n본문");
    });

    it("파일 이름의 문제를 알려 준다", () =>
    {
        expect(pathProblem(" ", [])).toBe("파일 이름을 적어 주세요.");
        expect(pathProblem("SKILL.md", [])).toBe("같은 이름의 파일이 있어요.");
        expect(pathProblem("a.md", ["a.md"])).toBe("같은 이름의 파일이 있어요.");
        expect(pathProblem("../a.md", [])).toBe("숨김 파일이나 상위 폴더는 쓸 수 없어요.");
        expect(pathProblem("scripts/run.sh", [])).toBeUndefined();
        expect(cleanPath("./scripts/run.sh ")).toBe("scripts/run.sh");
    });

    it("새 파일의 이름은 겹치지 않는다", () =>
    {
        expect(nextFilePath([])).toBe("notes.md");
        expect(nextFilePath(["notes.md"])).toBe("notes-2.md");
    });

    it("마크다운뿐이면 지시만 있고 다른 파일이 있으면 그 수를 말한다", () =>
    {
        expect(toolUse([{ path: "SKILL.md" }, { path: "ref/a.md" }])).toEqual({ scripts: false, label: "지시만 있어요" });
        expect(toolUse([{ path: "SKILL.md" }, { path: "scripts/run.sh" }])).toEqual({ scripts: true, label: "파일 1개가 있어요" });
    });

    it("버전 선택의 한 줄은 지금 · 제안 · 거절을 달아 준다", () =>
    {
        expect(versionOption({ version: 3, status: "approved" }, 3)).toBe("v3 · 지금");
        expect(versionOption({ version: 4, status: "proposed" }, 3)).toBe("v4 · 제안");
        expect(versionOption({ version: 2, status: "rejected" }, 3)).toBe("v2 · 거절");
        expect(versionOption({ version: 1, status: "approved" }, 3)).toBe("v1");
    });
});
