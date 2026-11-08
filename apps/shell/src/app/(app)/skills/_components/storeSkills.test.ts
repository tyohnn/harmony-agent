import { describe, expect, it } from "vitest";

import { expandSkills, filterSkills } from "./storeSkills";

const app = (slug: string, name: string, skills: ReadonlyArray<readonly [string, string]>, installed?: boolean) => ({
    listing: { slug },
    read: { displayName: name, skills: skills.map(([skill, description]) => ({ name: skill, description })) },
    publisherName: "퍼블리셔",
    ...(installed === true ? { installed: { versionId: "v1" } } : {}),
});

describe("스킬 스토어의 줄", () =>
{
    const rows = expandSkills([
        app("notes", "노트", [["summarize", "회의록을 요약해요"], ["translate", "번역해요"]], true),
        app("empty", "빈 앱", []),
        app("crm", "CRM", [["lead-triage", "리드를 분류해요"]]),
    ]);

    it("스킬이 없는 앱은 건너뛰고 스킬마다 한 줄로 펼친다", () =>
    {
        expect(rows.map((row) => `${row.appSlug}/${row.name}`)).toEqual(["notes/summarize", "notes/translate", "crm/lead-triage"]);
    });

    it("앱이 설치돼 있으면 줄도 설치됨이다", () =>
    {
        expect(rows.map((row) => row.installed)).toEqual([true, true, false]);
    });

    it("검색은 스킬 이름 · 설명 · 앱 이름을 보고 대소문자와 앞뒤 공백을 무시한다", () =>
    {
        expect(filterSkills(rows, "").length).toBe(3);
        expect(filterSkills(rows, "  SUMMARIZE ").map((row) => row.name)).toEqual(["summarize"]);
        expect(filterSkills(rows, "분류").map((row) => row.name)).toEqual(["lead-triage"]);
        expect(filterSkills(rows, "crm").map((row) => row.name)).toEqual(["lead-triage"]);
        expect(filterSkills(rows, "노트").map((row) => row.name)).toEqual(["summarize", "translate"]);
        expect(filterSkills(rows, "없는말")).toEqual([]);
    });
});
