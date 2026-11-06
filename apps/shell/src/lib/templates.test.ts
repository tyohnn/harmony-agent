import { describe, expect, it } from "vitest";

import type { Template } from "@os-playground/agents";
import { SEO_GEO_TEAM } from "@os-playground/agents/testing/seo-geo-team";

import { cleanTemplate, fieldIssue, firstBlockedStep, hasFinal, introductionText, issuesForStep, issueView, permissionLabel, splitList, stepOfIssue, templateLabel } from "./templates";

describe("고칠 곳의 문구와 자리", () =>
{
    it("채울 칸 · 승인 자리 · 팀원 · 일정은 템플릿에서 찾은 이름으로 자리를 적고, 고칠 곳이 있는 탭을 고른다", () =>
    {
        expect(issueView({ kind: "missing_value", at: "variables.company" }, SEO_GEO_TEAM)).toEqual({ tab: "config", where: "채울 칸 · 회사 이름", message: "채워 주세요." });
        expect(issueView({ kind: "unassigned_approval", at: "approvals.marketer" }, SEO_GEO_TEAM)).toMatchObject({ where: "승인 자리 · 승인 마케터" });
        expect(issueView({ kind: "invalid_budget", at: "members.publisher" }, SEO_GEO_TEAM)).toMatchObject({ tab: "members", where: "팀원 · 발행 담당" });
        expect(issueView({ kind: "invalid_cron", at: "schedules.analyst" }, SEO_GEO_TEAM)).toMatchObject({ tab: "schedules", where: "일정 · 성과 분석가" });
        expect(issueView({ kind: "invalid_path", at: "space/../밖.md" }, SEO_GEO_TEAM)).toMatchObject({ tab: "space", where: "팀 공간의 틀 · ../밖.md" });
        expect(issueView({ kind: "duplicate_path", at: "project/브리프.md" }, SEO_GEO_TEAM)).toMatchObject({ tab: "space", where: "프로젝트 템플릿 · 브리프.md" });
        expect(issueView({ kind: "unknown_member", at: "project.schedules[0]" }, SEO_GEO_TEAM)).toMatchObject({ tab: "space", where: "프로젝트 템플릿 · 일정" });
    });

    it("종류에 맞지 않는 값은 주소 칸이면 주소의 꼴을, 고르는 칸이면 고를 것을 알린다", () =>
    {
        expect(issueView({ kind: "invalid_value", at: "variables.site" }, SEO_GEO_TEAM).message).toBe("https://로 시작하는 주소를 적어 주세요.");
        expect(issueView({ kind: "invalid_value", at: "variables.language" }, SEO_GEO_TEAM).message).toBe("고를 것 가운데 하나를 골라 주세요.");
        expect(fieldIssue([{ kind: "missing_value", at: "variables.company" }], "variables.company", SEO_GEO_TEAM)).toBe("채워 주세요.");
        expect(fieldIssue([{ kind: "missing_value", at: "variables.company" }], "variables.site", SEO_GEO_TEAM)).toBeUndefined();
    });
});

describe("목적의 고칠 곳", () =>
{
    it("템플릿의 목적이 길면 그 탭에서, 칸을 채워 넘치면 계획 보기에서 알린다", () =>
    {
        expect(issueView({ kind: "purpose_too_long", at: "purpose" }, SEO_GEO_TEAM)).toEqual({ tab: "config", where: "일반 · 목적", message: "목적은 200자까지 적을 수 있어요." });
        expect(issueView({ kind: "purpose_too_long", at: "project.purpose" }, SEO_GEO_TEAM)).toMatchObject({ tab: "space", where: "프로젝트 템플릿 · 목적" });
        expect(issueView({ kind: "purpose_overflow", at: "purpose" }, SEO_GEO_TEAM).message).toBe("채운 값을 넣으면 200자를 넘어요. 값을 줄이거나 템플릿의 목적을 고쳐 주세요.");
        expect(stepOfIssue({ kind: "purpose_overflow", at: "project.purpose" })).toBe("review");
        expect(firstBlockedStep([{ kind: "purpose_overflow", at: "purpose" }])).toBe("review");
    });
});

describe("넣기 마법사의 걸음", () =>
{
    it("빠진 값은 채울 칸, 승인자는 승인자, 팀 이름과 넣는 사람은 조직, 템플릿 자체의 문제는 계획 보기의 고칠 곳이다", () =>
    {
        expect(stepOfIssue({ kind: "missing_value", at: "variables.company" })).toBe("values");
        expect(stepOfIssue({ kind: "approver_outside", at: "approvals.marketer" })).toBe("approvers");
        expect(stepOfIssue({ kind: "empty_team_name", at: "teamName" })).toBe("target");
        expect(stepOfIssue({ kind: "injector_cannot_write", at: "by" })).toBe("target");
        expect(stepOfIssue({ kind: "invalid_default", at: "variables.language" })).toBe("review");
    });

    it("계획이 서지 않으면 고칠 곳이 있는 첫 걸음으로 돌아가고, 걸음마다 제 고칠 곳만 보인다", () =>
    {
        const issues = [{ kind: "unassigned_approval", at: "approvals.marketer" }, { kind: "missing_value", at: "variables.site" }] as const;

        expect(firstBlockedStep(issues)).toBe("values");
        expect(issuesForStep("approvers", issues)).toEqual([issues[0]]);
        expect(firstBlockedStep([])).toBeUndefined();
    });
});

describe("저장 전의 다듬기", () =>
{
    it("비운 설명 · 기본값 · 첫 말 · 이유는 칸째 빼고, 고르는 칸이 아니면 고를 것을 빼며, 이름과 경로의 빈칸을 걷는다", () =>
    {
        const draft: Template = {
            ...SEO_GEO_TEAM,
            name: "  SEO 팀 ",
            description: " ",
            members: [{ ...SEO_GEO_TEAM.members[0]!, initialMessage: "" }, ...SEO_GEO_TEAM.members.slice(1)],
            apps: [{ appId: " cms ", permissions: ["conversation.read"], reason: "" }],
            space: [{ path: " 지침.md ", content: "# 지침" }],
            project: { ...SEO_GEO_TEAM.project, folders: ["리서치", " ", "원고 "], firstMessage: "" },
            variables: [
                { name: "company", label: "회사 이름 ", kind: "text", required: true, default: "", options: ["남은 것"] },
                { name: "language", label: "언어", kind: "choice", required: true, default: "한국어", options: ["한국어", " ", "English"] },
            ],
        };
        const cleaned = cleanTemplate(draft);

        expect(cleaned.name).toBe("SEO 팀");
        expect(cleaned).not.toHaveProperty("description");
        expect(cleaned.members[0]).not.toHaveProperty("initialMessage");
        expect(cleaned.apps).toEqual([{ appId: "cms", permissions: ["conversation.read"] }]);
        expect(cleaned.space).toEqual([{ path: "지침.md", content: "# 지침" }]);
        expect(cleaned.project.folders).toEqual(["리서치", "원고"]);
        expect(cleaned.project).not.toHaveProperty("firstMessage");
        expect(cleaned.variables).toEqual([
            { name: "company", label: "회사 이름", kind: "text", required: true },
            { name: "language", label: "언어", kind: "choice", required: true, default: "한국어", options: ["한국어", "English"] },
        ]);
    });

    it("목적은 앞뒤 빈칸을 걷고, 비운 팀 · 프로젝트의 목적은 칸째 뺀다", () =>
    {
        const spaced = cleanTemplate({ ...SEO_GEO_TEAM, purpose: "  매주 글을 내요 ", project: { ...SEO_GEO_TEAM.project, purpose: " 이번 달 글을 내요 " } });
        const emptied = cleanTemplate({ ...SEO_GEO_TEAM, purpose: " ", project: { ...SEO_GEO_TEAM.project, purpose: "" } });

        expect([spaced.purpose, spaced.project.purpose]).toEqual(["매주 글을 내요", "이번 달 글을 내요"]);
        expect(emptied).not.toHaveProperty("purpose");
        expect(emptied.project).not.toHaveProperty("purpose");
    });

    it("본보기 템플릿은 다듬어도 그대로이고, 목록은 쉼표와 줄로 나눈다", () =>
    {
        expect(cleanTemplate(SEO_GEO_TEAM)).toEqual(SEO_GEO_TEAM);
        expect(splitList("한국어, English\n日本語,,")).toEqual(["한국어", "English", "日本語"]);
        expect(templateLabel("0b5c6a3e-1f2d-4c8b-9a7e-123456789abc")).toBe("template_0b5c6a3e1f2d4c8b9a7e1234");
    });
});

describe("넣은 팀원의 소개", () =>
{
    it("이름 뒤의 조사는 받침으로 고른다. 한글은 글자로, 숫자는 소리로, 로마자는 l · m · n 으로 본다", () =>
    {
        expect([hasFinal("기획자"), hasFinal("발행 담당"), hasFinal("GEO 검수자"), hasFinal("에이전트 3"), hasFinal("에이전트 2"), hasFinal("Sam"), hasFinal("Bob")]).toEqual([false, true, false, true, false, true, false]);
    });

    it("팀 코디네이터는 팀 코디네이터라고 알리고, 하는 일은 설명을 접은 한 줄이며, 설명이 없어 역할과 같으면 적지 않는다", () =>
    {
        expect(introductionText({ name: "콘텐츠 기획자", role: "콘텐츠 기획자", line: "키워드로 이번 주의 글감과 브리프를 정하고 팀에 일을 나눈다", lead: true }))
            .toBe("안녕하세요, 콘텐츠 기획자예요. 이 팀의 팀 코디네이터예요.\n하는 일: 키워드로 이번 주의 글감과 브리프를 정하고 팀에 일을 나눈다");
        expect(introductionText({ name: "발행 담당", role: "발행 담당", line: "발행 담당", lead: false })).toBe("안녕하세요, 발행 담당이에요.");
        expect(introductionText({ name: "하늘", role: "작성자", line: "브리프대로 원고를 쓴다", lead: false })).toBe("안녕하세요, 작성자를 맡은 하늘이에요.\n하는 일: 브리프대로 원고를 쓴다");
        expect(introductionText({ name: "레오", role: "검색 담당", line: "검색 담당", lead: false })).toBe("안녕하세요, 검색 담당을 맡은 레오예요.");
    });
});

describe("필요한 앱의 권한 이름", () =>
{
    it("권한은 동의 화면과 같은 이름으로 서고, 9단계의 새 권한도 이름으로 서며, 모르는 이름은 그대로 둔다", () =>
    {
        expect(["conversation.read", "memory.write", "drive.write", "notify", "schedule", "agent.wake"].map(permissionLabel)).toEqual(["대화 읽기", "메모리 쓰기", "드라이브 쓰기", "알림 보내기", "다시 깨우기", "배포 깨우기"]);
        expect(permissionLabel("everything")).toBe("everything");
    });
});
