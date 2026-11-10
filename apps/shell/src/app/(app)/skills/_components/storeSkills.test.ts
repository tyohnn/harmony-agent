import { describe, expect, it } from "vitest";

import { exploreSections, expandSkills, expandStandalone, featured, filterByCategory, filterSkills, sortSkills, withPopularity } from "./storeSkills";

const app = (slug: string, name: string, skills: ReadonlyArray<readonly [string, string]>, installed?: boolean, installs = 0, publishedAt = "2026-01-01T00:00:00Z", categories?: ReadonlyArray<string>) => ({
    listing: { slug, publishedAt },
    installs,
    read: { displayName: name, description: `${name}의 설명`, ...(categories === undefined ? {} : { categories }), skills: skills.map(([skill, description]) => ({ name: skill, description })) },
    publisherName: "퍼블리셔",
    ...(installed === true ? { installed: { versionId: "v1" } } : {}),
});

describe("스킬 탐색의 줄", () =>
{
    const rows = expandSkills([
        app("notes", "노트", [["summarize", "회의록을 요약해요"], ["translate", "번역해요"]], true),
        app("empty", "빈 앱", []),
        app("crm", "CRM", [["lead-triage", "리드를 분류해요"]]),
    ]);

    it("스킬이 든 앱마다 한 줄이고 스킬이 없는 앱은 건너뛴다", () =>
    {
        expect(rows.map((row) => `${row.appSlug}/${row.name}/${row.skillCount}`)).toEqual(["notes/노트/2", "crm/CRM/1"]);
    });

    it("줄의 설명은 앱의 설명이고, 없으면 첫 스킬의 설명이다", () =>
    {
        const bare = expandSkills([{ ...app("x", "엑스", [["a", "첫 스킬 설명"]]), read: { displayName: "엑스", skills: [{ name: "a", description: "첫 스킬 설명" }] } }]);

        expect(rows[0]?.description).toBe("노트의 설명");
        expect(bare[0]?.description).toBe("첫 스킬 설명");
    });

    it("앱이 설치돼 있으면 줄도 설치됨이다", () =>
    {
        expect(rows.map((row) => row.installed)).toEqual([true, false]);
    });

    it("검색은 이름 · 설명 · 묶음에 든 스킬 이름을 보고 대소문자와 앞뒤 공백을 무시한다", () =>
    {
        expect(filterSkills(rows, "").length).toBe(2);
        expect(filterSkills(rows, "  SUMMARIZE ").map((row) => row.name)).toEqual(["노트"]);
        expect(filterSkills(rows, "crm").map((row) => row.name)).toEqual(["CRM"]);
        expect(filterSkills(rows, "노트의 설명").map((row) => row.name)).toEqual(["노트"]);
        expect(filterSkills(rows, "없는말")).toEqual([]);
    });

    it("정렬은 설치 수 · 게시한 때 · 이름 차례이고 같으면 이름 차례다", () =>
    {
        const list = expandSkills([
            app("a", "에이", [["x", "x"]], false, 5, "2026-03-01T00:00:00Z"),
            app("b", "비", [["y", "y"]], false, 9, "2026-02-01T00:00:00Z"),
            app("c", "씨", [["z", "z"]], false, 9, "2026-01-01T00:00:00Z"),
        ]);

        expect(sortSkills(list, "installs").map((row) => row.name)).toEqual(["비", "씨", "에이"]);
        expect(sortSkills(list, "recent").map((row) => row.name)).toEqual(["에이", "비", "씨"]);
        expect(sortSkills(list, "name").map((row) => row.name)).toEqual(["비", "씨", "에이"]);
        expect(list.map((row) => row.name)).toEqual(["에이", "비", "씨"]);
    });

    it("탐색의 첫 화면은 새 것과 많이 설치된 것 두 묶음이다", () =>
    {
        const list = expandSkills([app("a", "오래된 인기작", [["x", "x"]], false, 99, "2026-01-01T00:00:00Z"), app("b", "새 것", [["y", "y"]], false, 1, "2026-05-01T00:00:00Z")]);
        const [fresh, popular] = exploreSections(list);

        expect([fresh?.title, fresh?.all[0]?.name]).toEqual(["새 Skills", "새 것"]);
        expect([popular?.title, popular?.all[0]?.name]).toEqual(["가장 많이 설치된 Skills", "오래된 인기작"]);
    });

    it("필터는 고른 카테고리를 가진 줄만 남기고 모든 카테고리는 전부 남긴다", () =>
    {
        const list = expandSkills([
            app("a", "에이", [["x", "x"]], false, 0, "2026-01-01T00:00:00Z", ["디자인", "코드"]),
            app("b", "비", [["y", "y"]], false, 0, "2026-01-01T00:00:00Z", ["마케팅"]),
            app("c", "씨", [["z", "z"]]),
        ]);

        expect(filterByCategory(list, undefined).length).toBe(3);
        expect(filterByCategory(list, "코드").map((row) => row.name)).toEqual(["에이"]);
        expect(filterByCategory(list, "법무")).toEqual([]);
    });

    it("추천 배너는 설치하지 않은 줄 가운데 설치 수 1위이고 모두 설치했으면 서지 않는다", () =>
    {
        const list = expandSkills([app("a", "인기작", [["x", "x"]], true, 99), app("b", "차선작", [["y", "y"]], false, 5), app("c", "꼴찌", [["z", "z"]], false, 1)]);

        expect(featured(list)?.name).toBe("차선작");
        expect(featured(expandSkills([app("a", "인기작", [["x", "x"]], true, 99)]))).toBeUndefined();
        expect(featured([])).toBeUndefined();
    });

    it("많이 사용됨 정렬은 모든 조직의 호출 수 차례이고 기록이 없으면 뒤에 선다", () =>
    {
        const list = withPopularity(expandSkills([app("a", "에이", [["x", "x"]]), app("b", "비", [["y", "y"]]), app("c", "씨", [["z", "z"]])]), { b: 9, c: 3 });

        expect(sortSkills(list, "popular").map((row) => row.name)).toEqual(["비", "씨", "에이"]);
        expect(list.map((row) => row.runs)).toEqual([undefined, 9, 3]);
    });

    it("독립 스킬은 추가한 조직의 수가 설치 수이고 이 조직이 추가했으면 설치됨이다", () =>
    {
        const rows = expandStandalone([{ id: "l1", name: "weekly", description: "주간 보고", categories: ["글쓰기"], publisherName: "캠프라인", publishedAt: "2026-01-01T00:00:00Z", adds: 4, added: true }]);

        expect(rows[0]).toMatchObject({ kind: "standalone", appSlug: "l1", name: "weekly", publisher: "캠프라인", installs: 4, installed: true, categories: ["글쓰기"] });
        expect(withPopularity(rows, { l1: 9 })[0]?.runs).toBeUndefined();
    });
});
