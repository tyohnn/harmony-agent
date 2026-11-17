import { describe, expect, it } from "vitest";

import type { Template } from "./template";
import { placeholdersIn, renderTemplate } from "./template-render";
import { SEO_GEO_TEAM } from "./testing/seo-geo-team";

/**
 * 채울 칸을 템플릿에 넣는다(11단계). 넣는 조직이 채운 값이 프롬프트 · 첫 메시지 · 일정의 말 · 팀 공간과 프로젝트의 파일에 들어간다.
 */
const filled = { company: "가나 커피", site: "https://gana.coffee", competitors: "다라 커피\n마바 커피", language: "한국어" };

const rendered = (template: Template, values: Readonly<Record<string, string>>): Template =>
{
    const outcome = renderTemplate(template, values);

    return outcome.kind === "rendered" ? outcome.template : template;
};

describe("채울 칸 넣기", () =>
{
    it("채운 값은 프롬프트 · 첫 메시지 · 일정의 말 · 팀 공간과 프로젝트의 파일에 들어가고, 경로와 정의의 다른 칸은 그대로다", () =>
    {
        const template = rendered(SEO_GEO_TEAM, filled);

        expect(template.members[0]?.agent.system).toBe(
            "당신은 가나 커피의 키워드 리서처입니다. https://gana.coffee 가 다루는 주제에서 검색량이 오르는 키워드와 AI 답변에 자주 나오는 질문을 찾고, 경쟁사(다라 커피, 마바 커피)가 이미 잡은 키워드는 따로 표시하세요. 결과는 한국어로 씁니다.",
        );
        expect(template.schedules[0]?.message).toBe("이번 주 가나 커피 키워드 후보 스무 개를 찾아 팀 공간에 정리해 주세요.");
        expect(template.space[0]).toEqual({ path: "브랜드-톤-가이드.md", content: expect.stringContaining("# 가나 커피 브랜드 톤 가이드\n\n- 언어: 한국어") });
        expect(template.project.firstMessage).toBe("https://gana.coffee 에 이번 달에 올릴 글의 계획을 세워 주세요. 팀 공간의 브랜드 톤 가이드를 먼저 읽어 주세요.");
        expect(template.project.files[0]?.content).toContain("- 사이트: https://gana.coffee");
        expect(template.members[0]?.agent.tools).toEqual(SEO_GEO_TEAM.members[0]?.agent.tools);
        expect(JSON.stringify(template)).not.toMatch(/\{\{\s*(company|site|competitors|language)\s*\}\}/);
    });

    it("비운 칸은 기본값으로 채우고, 기본값이 없는 선택 칸은 빈 텍스트로 채운다", () =>
    {
        const outcome = renderTemplate(SEO_GEO_TEAM, { company: "가나 커피", site: "https://gana.coffee", language: " " });

        expect(outcome).toMatchObject({ kind: "rendered", values: { company: "가나 커피", site: "https://gana.coffee", competitors: "", language: "한국어" } });
    });

    it("기본값도 없는 필수 칸을 비우면 아무것도 넣지 않고 빠진 칸을 모두 돌려준다", () =>
    {
        expect(renderTemplate(SEO_GEO_TEAM, { company: "  " })).toEqual({
            kind: "invalid_values",
            issues: [{ kind: "missing_value", at: "variables.company" }, { kind: "missing_value", at: "variables.site" }],
        });
    });

    it("주소 칸은 http · https 주소만, 선택하는 칸은 선택할 것 가운데서만 받는다", () =>
    {
        expect(renderTemplate(SEO_GEO_TEAM, { ...filled, site: "gana.coffee", language: "Deutsch" })).toEqual({
            kind: "invalid_values",
            issues: [{ kind: "invalid_value", at: "variables.site" }, { kind: "invalid_value", at: "variables.language" }],
        });
    });

    it("목록 칸은 줄이나 쉼표로 나눈 값을 쉼표로 이어 넣고, 빈 항목은 버린다", () =>
    {
        expect(renderTemplate(SEO_GEO_TEAM, { ...filled, competitors: "다라 커피, ,마바 커피\n\n사아 커피" })).toMatchObject({ values: { competitors: "다라 커피, 마바 커피, 사아 커피" } });
    });

    it("선언하지 않은 칸의 값을 주면 받지 않는다. 칸 이름의 오타를 조용히 넘기지 않는다", () =>
    {
        expect(renderTemplate(SEO_GEO_TEAM, { ...filled, compnay: "가나" })).toEqual({ kind: "invalid_values", issues: [{ kind: "unknown_variable", at: "variables.compnay" }] });
    });

    it("선언하지 않은 자리표시는 그대로 두고 위치와 함께 알린다. 글쓴이 에이전트가 채울 프레임일 수 있다", () =>
    {
        const outcome = renderTemplate(SEO_GEO_TEAM, filled);

        expect(outcome).toMatchObject({ kind: "rendered", unknownPlaceholders: [{ name: "키워드", at: "project/브리프.md" }] });
        expect(outcome.kind === "rendered" ? outcome.template.project.files[0]?.content : "").toContain("- 키워드: {{키워드}}");
    });

    it("팀과 프로젝트의 목적에도 채운 값이 들어간다", () =>
    {
        const template = rendered(SEO_GEO_TEAM, filled);

        expect(template.purpose).toBe("가나 커피의 글이 검색과 AI 답변에 함께 잡히도록 매주 기획하고 쓰고 발행해요.");
        expect(template.project.purpose).toBe("https://gana.coffee 에 이번 달 올릴 글을 기획하고 발행해요.");
    });

    it("값 안의 자리표시는 다시 채우지 않는다. 넣는 조직이 적은 텍스트가 다른 칸을 끌어오지 못한다", () =>
    {
        const outcome = renderTemplate(SEO_GEO_TEAM, { ...filled, company: "{{site}}" });

        expect(outcome.kind === "rendered" ? outcome.template.schedules[0]?.message : "").toBe("이번 주 {{site}} 키워드 후보 스무 개를 찾아 팀 공간에 정리해 주세요.");
    });
});

describe("자리표시 찾기", () =>
{
    it("중괄호 둘 사이의 이름을 찾고, 안쪽 빈칸은 무시하며, 이름이 아닌 것은 자리표시가 아니다", () =>
    {
        expect(placeholdersIn("{{company}} 와 {{ site }} 와 {{회사_이름}} 그리고 {{ 두 낱말 }} · {{}} · {company}")).toEqual(["company", "site", "회사_이름"]);
    });
});
