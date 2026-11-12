import { describe, expect, it } from "vitest";

import { findSkillRoot, readSkillMd, uploadKind } from "./skillUpload";

const entry = (path: string, size = 10) => ({ path, size });

describe("스킬 업로드", () =>
{
    it(".md 는 앞머리의 name 과 description 이 없으면 거절한다", () =>
    {
        expect(readSkillMd("본문만 있어요")).toMatchObject({ ok: false });
        expect(readSkillMd("---\nname: a\n---\n본문")).toMatchObject({ ok: false });
        expect(readSkillMd("---\nname: weekly\ndescription: 주간 보고\n---\n본문")).toEqual({ ok: true, name: "weekly", description: "주간 보고" });
    });

    it(".zip · .skill 은 SKILL.md 가 맨 위나 최상위 폴더 하나 안에 없으면 거절한다", () =>
    {
        expect(findSkillRoot([entry("notes.md")])).toMatchObject({ ok: false });
        expect(findSkillRoot([entry("a/SKILL.md"), entry("b/x.md")])).toMatchObject({ ok: false });
        expect(findSkillRoot([entry("SKILL.md"), entry("ref/a.md")])).toEqual({ ok: true, prefix: "", paths: ["SKILL.md", "ref/a.md"] });
        expect(findSkillRoot([entry("weekly/SKILL.md"), entry("weekly/ref/a.md")])).toEqual({ ok: true, prefix: "weekly/", paths: ["SKILL.md", "ref/a.md"] });
    });

    it("숨김 파일과 맥 압축의 찌꺼기는 뺀다", () =>
    {
        const found = findSkillRoot([entry("SKILL.md"), entry(".DS_Store"), entry("__MACOSX/._SKILL.md"), entry("ref/.git/config")]);

        expect(found).toEqual({ ok: true, prefix: "", paths: ["SKILL.md"] });
    });

    it("업로드할 수 있는 파일은 .md · .zip · .skill 이다", () =>
    {
        expect(["a.md", "A.ZIP", "b.skill", "c.txt"].map(uploadKind)).toEqual(["md", "zip", "zip", undefined]);
    });
});
