import { describe, expect, it } from "vitest";

import { exploreSections, expandSkills, filterSkills, sortSkills } from "./storeSkills";

const app = (slug: string, name: string, skills: ReadonlyArray<readonly [string, string]>, installed?: boolean, installs = 0, publishedAt = "2026-01-01T00:00:00Z") => ({
    listing: { slug, publishedAt },
    installs,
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

    it("정렬은 설치 수 · 게시한 때 · 이름 차례이고 같으면 이름 차례다", () =>
    {
        const list = expandSkills([
            app("a", "에이", [["bravo", "b"]], false, 5, "2026-03-01T00:00:00Z"),
            app("b", "비", [["alpha", "a"], ["charlie", "c"]], false, 9, "2026-02-01T00:00:00Z"),
        ]);

        expect(sortSkills(list, "installs").map((row) => row.name)).toEqual(["alpha", "charlie", "bravo"]);
        expect(sortSkills(list, "recent").map((row) => row.name)).toEqual(["bravo", "alpha", "charlie"]);
        expect(sortSkills(list, "name").map((row) => row.name)).toEqual(["alpha", "bravo", "charlie"]);
        expect(list.map((row) => row.name)).toEqual(["bravo", "alpha", "charlie"]);
    });

    it("탐색의 첫 화면은 새 것과 많이 설치된 것 두 묶음이다", () =>
    {
        const list = expandSkills([app("a", "에이", [["old-hit", "x"]], false, 99, "2026-01-01T00:00:00Z"), app("b", "비", [["fresh", "y"]], false, 1, "2026-05-01T00:00:00Z")]);
        const [fresh, popular] = exploreSections(list);

        expect([fresh?.title, fresh?.all[0]?.name]).toEqual(["새 Skills", "fresh"]);
        expect([popular?.title, popular?.all[0]?.name]).toEqual(["가장 많이 설치된 Skills", "old-hit"]);
    });
});
