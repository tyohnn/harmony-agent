import { describe, expect, it } from "vitest";

import { diffTemplates, type Template } from "@os-playground/agents";
import { SEO_GEO_TEAM } from "@os-playground/agents/testing/seo-geo-team";

import { changeSections, lineDiff } from "./templateDiff";

describe("버전 내력의 차이(렌더링됨)", () =>
{
    it("설명만 바꾼 버전은 일반 단락에 전과 후를 적은 바뀜 줄 하나다", () =>
    {
        const after: Template = { ...SEO_GEO_TEAM, description: "매주 글 세 편을 내는 팀" };

        expect(changeSections(diffTemplates(SEO_GEO_TEAM, after), SEO_GEO_TEAM, after)).toEqual([
            { title: "일반", rows: [{ change: "changed", label: "설명", detail: `「${SEO_GEO_TEAM.description ?? ""}」 → 「매주 글 세 편을 내는 팀」` }] },
        ]);
        expect(changeSections(diffTemplates(SEO_GEO_TEAM, SEO_GEO_TEAM), SEO_GEO_TEAM, SEO_GEO_TEAM)).toEqual([]);
    });

    it("팀의 목적은 일반에, 프로젝트 템플릿의 목적은 프로젝트 템플릿에 전과 후를 적은 바뀜 줄로 선다", () =>
    {
        const after: Template = { ...SEO_GEO_TEAM, purpose: "매주 글 세 편을 내요.", project: { ...SEO_GEO_TEAM.project, purpose: "" } };

        expect(changeSections(diffTemplates(SEO_GEO_TEAM, after), SEO_GEO_TEAM, after)).toEqual([
            { title: "일반", rows: [{ change: "changed", label: "목적", detail: `「${SEO_GEO_TEAM.purpose ?? ""}」 → 「매주 글 세 편을 내요.」` }] },
            { title: "프로젝트 템플릿", rows: [{ change: "changed", label: "목적", detail: `「${SEO_GEO_TEAM.project.purpose ?? ""}」 → 비어 있음` }] },
        ]);
    });

    it("팀원은 역할로 적고, 뺀 팀원은 앞 버전에서 찾으며, 바뀐 팀원은 바뀐 칸을 · 팀 코디네이터는 전과 후를 적는다", () =>
    {
        const [researcher, planner, writer] = SEO_GEO_TEAM.members;
        const after: Template = {
            ...SEO_GEO_TEAM,
            members: [researcher!, { ...planner!, budgetUsd: 3 }, { ...writer!, key: "social", role: "소셜 담당" }],
            lead: "social",
            schedules: SEO_GEO_TEAM.schedules.slice(0, 2),
            variables: SEO_GEO_TEAM.variables.slice(0, 3),
        };
        const sections = changeSections(diffTemplates(SEO_GEO_TEAM, after), SEO_GEO_TEAM, after);

        expect(sections.find((section) => section.title === "팀원")?.rows).toEqual([
            { change: "added", label: "소셜 담당" },
            ...["작성자", "GEO 검수자", "발행 담당", "성과 분석가"].map((label) => ({ change: "removed", label })),
            { change: "changed", label: "콘텐츠 기획자", detail: "예산" },
            { change: "changed", label: "팀 코디네이터", detail: "콘텐츠 기획자 → 소셜 담당" },
        ]);
        expect(sections.find((section) => section.title === "일정")?.rows).toEqual([{ change: "removed", label: "성과 분석가" }]);
        expect(sections.find((section) => section.title === "채울 칸")?.rows).toEqual([{ change: "removed", label: "언어" }]);
    });
});

describe("버전 내력의 차이(원본)", () =>
{
    it("바뀐 줄은 뺀 줄 다음에 더한 줄이 서고, 앞뒤 줄 번호를 단다", () =>
    {
        expect(lineDiff("a\nb\nc", "a\nx\nc")).toEqual([
            { kind: "hunk", text: "@@ -1,3 +1,3 @@" },
            { kind: "context", old: 1, new: 1, text: "a" },
            { kind: "del", old: 2, text: "b" },
            { kind: "add", new: 2, text: "x" },
            { kind: "context", old: 3, new: 3, text: "c" },
        ]);
        expect(lineDiff("같다", "같다")).toEqual([]);
    });

    it("바뀐 줄에서 먼 같은 줄은 덩어리 헤더로 접는다", () =>
    {
        const before = Array.from({ length: 20 }, (_, index) => `줄 ${index + 1}`);
        const after = before.map((line, index) => (index === 1 || index === 17 ? `${line} 고침` : line));
        const lines = lineDiff(before.join("\n"), after.join("\n"), 1);

        expect(lines.filter((line) => line.kind === "hunk")).toEqual([{ kind: "hunk", text: "@@ -1,3 +1,3 @@" }, { kind: "hunk", text: "@@ -17,3 +17,3 @@" }]);
        expect(lines.filter((line) => line.kind !== "hunk")).toHaveLength(8);
    });
});
