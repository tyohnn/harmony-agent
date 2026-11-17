import { describe, expect, it } from "vitest";

import { introductionsOf, planInjection, type InjectionInput } from "./template-plan";
import { SEO_GEO_TEAM } from "./testing/seo-geo-team";

/**
 * 템플릿을 다른 조직에 넣을 계획(11단계). 무엇이 생기는지(정의 · 배포 · 팀 · 팀장 · 일정 · 팀 공간 파일 · 승인자)와 무엇이 모자란지
 * (앱)를 넣기 전에 한 장으로 보인다. 계획이 서지 않으면 아무것도 만들지 않는다.
 *
 * 넣는 조직: 소유자 「대표」, 마케터 「민지」, 디자이너 「서준」.
 */
const OWNER = "00000000-0000-4000-8000-0000000000b1";
const MINJI = "00000000-0000-4000-8000-0000000000b2";
const SEOJUN = "00000000-0000-4000-8000-0000000000b3";

const input: InjectionInput = {
    values: { company: "가나 커피", site: "https://gana.coffee", competitors: "다라 커피", language: "English" },
    approvers: { marketer: MINJI },
    by: OWNER,
    people: [{ userId: OWNER, role: "owner" }, { userId: MINJI, role: "member" }, { userId: SEOJUN, role: "member" }],
    installedApps: [{ appId: "search-console", permissions: ["conversation.read"] }],
};

describe("템플릿을 넣을 계획", () =>
{
    it("팀원마다 정의와 그 정의를 고정할 배포가 서고, 배포의 이름은 역할이며, 채운 값이 프롬프트에 들어간다", () =>
    {
        const plan = planInjection(SEO_GEO_TEAM, input);

        expect(plan.kind).toBe("planned");
        expect(plan.kind === "planned" ? plan.members.map((member) => [member.key, member.deployment.name]) : []).toEqual([
            ["researcher", "키워드 리서처"], ["planner", "콘텐츠 기획자"], ["writer", "작성자"], ["geo_checker", "GEO 검수자"], ["publisher", "발행 담당"], ["analyst", "성과 분석가"],
        ]);
        expect(plan).toMatchObject({ team: { name: "SEO/GEO 콘텐츠 팀" }, lead: "planner" });
        expect(plan.kind === "planned" ? plan.members[0]?.definition.system : "").toContain("가나 커피의 키워드 리서처");
    });

    it("팀 일정은 그 팀원의 배포에 일정과 첫 메시지로 들어가고, 일정이 없는 팀원의 배포에는 일정이 없다", () =>
    {
        const plan = planInjection(SEO_GEO_TEAM, input);
        const deployments = plan.kind === "planned" ? plan.members.map((member) => member.deployment) : [];

        expect(deployments[0]).toEqual({ name: "키워드 리서처", schedule: { type: "cron", expression: "0 9 * * 1", timezone: "Asia/Seoul" }, initialMessage: "이번 주 가나 커피 키워드 후보 스무 개를 찾아 팀 공간에 정리해 주세요." });
        expect(deployments[4]).toEqual({ name: "발행 담당", budgetUsd: 2 });
        expect(plan).toMatchObject({ schedules: [{ member: "researcher" }, { member: "planner" }, { member: "analyst", message: "이번 주 https://gana.coffee 의 성과 보고서를 써 주세요." }] });
    });

    it("팀 공간에는 템플릿 파일이 채운 값으로 서고, 승인 자리에는 선택한 사람이 선다", () =>
    {
        const plan = planInjection(SEO_GEO_TEAM, input);

        expect(plan).toMatchObject({
            spaceFiles: [{ path: "브랜드-톤-가이드.md", content: expect.stringContaining("- 언어: English") }, { path: "체크리스트/GEO-점검표.md" }],
            approvers: [{ slot: "marketer", label: "승인 마케터", userId: MINJI }],
            values: { company: "가나 커피", site: "https://gana.coffee", competitors: "다라 커피", language: "English" },
        });
    });

    it("조직에 없는 앱과 권한이 모자란 앱은 빠진 앱으로 알리되 계획은 선다. 앱은 넣은 뒤에 설치할 수 있다", () =>
    {
        const partial = { ...input, installedApps: [{ appId: "cms", permissions: ["conversation.read"] }] };

        expect(planInjection(SEO_GEO_TEAM, partial)).toMatchObject({
            kind: "planned",
            missingApps: [{ appId: "search-console", installed: false, permissions: ["conversation.read"] }, { appId: "cms", installed: true, permissions: ["memory.read"] }],
        });
        expect(planInjection(SEO_GEO_TEAM, { ...input, installedApps: [...input.installedApps, { appId: "cms", permissions: ["conversation.read", "memory.read"] }] })).toMatchObject({ missingApps: [] });
    });

    it("팀 채널에 올릴 소개는 팀장부터 팀원마다 이름 · 역할 · 한 줄 소개를 담고, 설명이 빈 팀원은 역할로 소개한다. 계획은 아무것도 올리지 않는다", () =>
    {
        const quiet = { ...SEO_GEO_TEAM, members: SEO_GEO_TEAM.members.map((member) => (member.key === "analyst" ? { ...member, agent: { ...member.agent, description: " \n " } } : member)) };
        const plan = planInjection(quiet, input);
        const introductions = plan.kind === "planned" ? plan.introductions : [];

        expect(introductions.map((row) => [row.key, row.lead])).toEqual([["planner", true], ["researcher", false], ["writer", false], ["geo_checker", false], ["publisher", false], ["analyst", false]]);
        expect(introductions[0]).toEqual({ key: "planner", name: "콘텐츠 기획자", role: "콘텐츠 기획자", line: "키워드로 이번 주의 글감과 브리프를 정하고 팀에 일을 나눈다", lead: true });
        expect(introductions.at(-1)).toMatchObject({ key: "analyst", line: "성과 분석가" });
    });

    it("소개의 한 줄은 줄바꿈을 접고 채운 값이 들어간다", () =>
    {
        const described = { ...SEO_GEO_TEAM, members: SEO_GEO_TEAM.members.map((member) => (member.key === "writer" ? { ...member, agent: { ...member.agent, description: "{{company}}의 글을\n  브리프대로 쓴다" } } : member)) };

        expect(introductionsOf(described).find((row) => row.key === "writer")?.line).toBe("{{company}}의 글을 브리프대로 쓴다");
        expect(planInjection(described, input)).toMatchObject({ introductions: expect.arrayContaining([expect.objectContaining({ key: "writer", line: "가나 커피의 글을 브리프대로 쓴다" })]) });
    });

    it("선언하지 않은 자리표시는 계획에 담아 넣기 전에 보인다", () =>
    {
        expect(planInjection(SEO_GEO_TEAM, input)).toMatchObject({ unknownPlaceholders: [{ name: "키워드", at: "project/브리프.md" }] });
    });

    it("팀 이름을 주면 그 이름으로, 주지 않으면 템플릿의 이름으로 팀이 선다. 빈 이름으로는 서지 않는다", () =>
    {
        expect(planInjection(SEO_GEO_TEAM, { ...input, teamName: " 가나 콘텐츠팀 " })).toMatchObject({ team: { name: "가나 콘텐츠팀" } });
        expect(planInjection(SEO_GEO_TEAM, { ...input, teamName: " " })).toEqual({ kind: "invalid", issues: [{ kind: "empty_team_name", at: "teamName" }] });
    });
});

describe("넣을 팀의 목적", () =>
{
    it("템플릿을 넣으면 만든 팀의 목적이 칸을 채운 텍스트로 선다", () =>
    {
        const plan = planInjection(SEO_GEO_TEAM, input);

        expect(plan).toMatchObject({ team: { purpose: "가나 커피의 글이 검색과 AI 답변에 함께 잡히도록 매주 기획하고 쓰고 발행해요." } });
        expect(plan.kind === "planned" ? plan.content.project.purpose : "").toBe("https://gana.coffee 에 이번 달 올릴 글을 기획하고 발행해요.");
    });

    it("칸을 채워 200자를 넘으면 그 칸을 알리고 계획을 세우지 않는다. 팀과 프로젝트의 목적을 따로 검사한다", () =>
    {
        const company = "가".repeat(180);
        const site = `https://${"a".repeat(180)}.coffee`;

        expect(planInjection(SEO_GEO_TEAM, { ...input, values: { ...input.values, company } })).toEqual({ kind: "invalid", issues: [{ kind: "purpose_overflow", at: "purpose" }] });
        expect(planInjection(SEO_GEO_TEAM, { ...input, values: { ...input.values, company, site } })).toEqual({
            kind: "invalid",
            issues: [{ kind: "purpose_overflow", at: "purpose" }, { kind: "purpose_overflow", at: "project.purpose" }],
        });
    });

    it("목적 없는 지난 버전의 템플릿도 계획이 서고, 만들 팀의 목적은 빈 텍스트다", () =>
    {
        const { purpose: _purpose, ...older } = SEO_GEO_TEAM;

        expect(planInjection(older, input)).toMatchObject({ kind: "planned", team: { name: "SEO/GEO 콘텐츠 팀", purpose: "" } });
    });
});

describe("넣지 못하는 때", () =>
{
    it("모든 승인 자리에 넣는 조직의 사람이 서야 한다. 비운 자리 · 없는 자리 · 조직 밖의 사람은 받지 않는다", () =>
    {
        const stranger = "00000000-0000-4000-8000-0000000000c9";

        expect(planInjection(SEO_GEO_TEAM, { ...input, approvers: {} })).toEqual({ kind: "invalid", issues: [{ kind: "unassigned_approval", at: "approvals.marketer" }] });
        expect(planInjection(SEO_GEO_TEAM, { ...input, approvers: { marketer: stranger, editor: MINJI } })).toEqual({
            kind: "invalid",
            issues: [{ kind: "approver_outside", at: "approvals.marketer" }, { kind: "unknown_approval", at: "approvals.editor" }],
        });
    });

    it("넣는 사람은 그 조직의 소유자이거나 승인자로 팀에 드는 사람이다. 새 팀 공간에 프레임을 쓸 수 있어야 한다", () =>
    {
        expect(planInjection(SEO_GEO_TEAM, { ...input, by: MINJI })).toMatchObject({ kind: "planned" });
        expect(planInjection(SEO_GEO_TEAM, { ...input, by: SEOJUN })).toEqual({ kind: "invalid", issues: [{ kind: "injector_cannot_write", at: "by" }] });
        expect(planInjection(SEO_GEO_TEAM, { ...input, by: "00000000-0000-4000-8000-0000000000c9" })).toEqual({ kind: "invalid", issues: [{ kind: "injector_outside", at: "by" }] });
    });

    it("채우지 못한 칸과 승인 자리의 문제를 한꺼번에 돌려준다", () =>
    {
        expect(planInjection(SEO_GEO_TEAM, { ...input, values: { site: "주소 아님" }, approvers: {} })).toEqual({
            kind: "invalid",
            issues: [{ kind: "missing_value", at: "variables.company" }, { kind: "invalid_value", at: "variables.site" }, { kind: "unassigned_approval", at: "approvals.marketer" }],
        });
    });

    it("검사를 지나지 못한 템플릿은 값을 보기 전에 그 이유로 멈춘다", () =>
    {
        expect(planInjection({ ...SEO_GEO_TEAM, lead: "ghost" }, input)).toEqual({ kind: "invalid", issues: [{ kind: "unknown_lead", at: "lead" }] });
    });
});
