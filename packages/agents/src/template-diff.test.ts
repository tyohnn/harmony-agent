import { describe, expect, it } from "vitest";

import type { Template } from "./template";
import { diffTemplates, isEmptyDiff } from "./template-diff";
import { SEO_GEO_TEAM } from "./testing/seo-geo-team";

/**
 * 템플릿 두 버전의 차이(11단계). v1 을 넣은 조직이 올리기를 선택할 때 무엇이 바뀌는지 보이는 화면의 재료다.
 * 팀원과 팀 일정은 팀원의 키로, 파일은 경로로, 칸 · 자리 · 앱은 그 이름으로 비교한다.
 */
const [researcher, planner, writer, , , analyst] = SEO_GEO_TEAM.members;

const social: Template["members"][number] = { ...planner!, key: "social", role: "소셜 담당" };

const v2: Template = {
    ...SEO_GEO_TEAM,
    members: [
        researcher!,
        planner!,
        { ...writer!, agent: { ...writer!.agent, system: `${writer!.agent.system ?? ""} 문단은 세 줄을 넘기지 마세요.` } },
        ...SEO_GEO_TEAM.members.slice(3, 5),
        social,
    ],
    lead: "social",
    schedules: [
        { ...SEO_GEO_TEAM.schedules[0]!, expression: "0 8 * * 1" },
        SEO_GEO_TEAM.schedules[1]!,
        { member: "social", expression: "0 12 * * 3", timezone: "Asia/Seoul", message: "이번 주 소셜 글을 써 주세요." },
    ],
    space: [
        SEO_GEO_TEAM.space[0]!,
        { ...SEO_GEO_TEAM.space[1]!, content: `${SEO_GEO_TEAM.space[1]!.content}4. 표가 있는가\n` },
        { path: "소셜-가이드.md", content: "# 소셜 가이드\n" },
    ],
    project: { ...SEO_GEO_TEAM.project, folders: ["리서치", "원고", "소셜"], firstMessage: "이번 달 계획을 세워 주세요.", schedules: [] },
    apps: [SEO_GEO_TEAM.apps[0]!, { ...SEO_GEO_TEAM.apps[1]!, permissions: ["conversation.read"] }, { appId: "sns", permissions: ["conversation.read"] }],
    approvals: [],
    variables: [...SEO_GEO_TEAM.variables.slice(0, 3), { name: "tone", label: "말투", kind: "text", required: false }],
};

describe("템플릿 버전의 차이", () =>
{
    it("같은 템플릿은 차이가 없다. 칸의 차례만 다른 정의도 같은 것이다", () =>
    {
        const reordered: Template = { ...SEO_GEO_TEAM, members: SEO_GEO_TEAM.members.map(({ agent: { tools, ...config }, ...rest }) => ({ ...rest, agent: { tools, ...config } })) };

        expect(isEmptyDiff(diffTemplates(SEO_GEO_TEAM, reordered))).toBe(true);
        expect(isEmptyDiff(diffTemplates(SEO_GEO_TEAM, v2))).toBe(false);
    });

    it("더한 팀원 · 뺀 팀원 · 바뀐 팀원을 키로 나누고, 바뀐 팀원은 바뀐 칸을 함께 준다", () =>
    {
        expect(diffTemplates(SEO_GEO_TEAM, v2).members).toEqual({ added: ["social"], removed: ["analyst"], changed: [{ key: "writer", fields: ["agent"] }] });
        expect(diffTemplates(SEO_GEO_TEAM, { ...SEO_GEO_TEAM, members: [{ ...researcher!, role: "검색어 리서처", budgetUsd: 1 }, ...SEO_GEO_TEAM.members.slice(1)] }).members.changed)
            .toEqual([{ key: "researcher", fields: ["role", "budgetUsd"] }]);
        expect(analyst?.key).toBe("analyst");
    });

    it("팀장이 바뀌면 전과 후를 주고, 그대로면 주지 않는다", () =>
    {
        expect(diffTemplates(SEO_GEO_TEAM, v2).lead).toEqual({ before: "planner", after: "social" });
        expect(diffTemplates(SEO_GEO_TEAM, SEO_GEO_TEAM)).not.toHaveProperty("lead");
    });

    it("팀 일정은 팀원마다 비교해 더한 것 · 뺀 것 · 바뀐 것을 준다", () =>
    {
        expect(diffTemplates(SEO_GEO_TEAM, v2).schedules).toEqual({ added: ["social"], removed: ["analyst"], changed: ["researcher"] });
    });

    it("팀 공간의 프레임은 경로로 비교하고, 프로젝트 템플릿은 폴더 · 파일 · 첫 메시지 · 일정을 따로 준다", () =>
    {
        const diff = diffTemplates(SEO_GEO_TEAM, v2);

        expect(diff.space).toEqual({ added: ["소셜-가이드.md"], removed: [], changed: ["체크리스트/GEO-점검표.md"] });
        expect(diff.project).toEqual({
            folders: { added: ["소셜"], removed: ["보고서"], changed: [] },
            files: { added: [], removed: [], changed: [] },
            firstMessage: true,
            purpose: false,
            schedules: { added: [], removed: ["analyst 0 18 * * 5 Asia/Seoul"], changed: [] },
        });
    });

    it("이름과 설명이 바뀌면 바뀐 칸을 주고, 설명을 비우거나 처음 적어도 바뀐 것이다", () =>
    {
        const { description: _description, ...undescribed } = SEO_GEO_TEAM;

        expect(diffTemplates(SEO_GEO_TEAM, SEO_GEO_TEAM).general).toEqual([]);
        expect(diffTemplates(SEO_GEO_TEAM, { ...SEO_GEO_TEAM, description: "매주 글 세 편을 내는 팀" }).general).toEqual(["description"]);
        expect(diffTemplates(SEO_GEO_TEAM, { ...SEO_GEO_TEAM, name: "콘텐츠 팀", description: "매주 글 세 편을 내는 팀" }).general).toEqual(["name", "description"]);
        expect(diffTemplates(undescribed, SEO_GEO_TEAM).general).toEqual(["description"]);
        expect(isEmptyDiff(diffTemplates(SEO_GEO_TEAM, { ...SEO_GEO_TEAM, description: "매주 글 세 편을 내는 팀" }))).toBe(false);
    });

    it("팀의 목적이 바뀌면 일반에 서고, 프로젝트 템플릿의 목적이 바뀌면 프로젝트 템플릿에 선다. 목적을 처음 적어도 바뀐 것이다", () =>
    {
        const { purpose: _purpose, ...older } = SEO_GEO_TEAM;
        const project = { ...SEO_GEO_TEAM.project, purpose: "이번 달 글 세 편을 내요." };

        expect(diffTemplates(SEO_GEO_TEAM, { ...SEO_GEO_TEAM, purpose: "매주 글 세 편을 내요." }).general).toEqual(["purpose"]);
        expect(diffTemplates(older, SEO_GEO_TEAM).general).toEqual(["purpose"]);
        expect(diffTemplates(SEO_GEO_TEAM, { ...SEO_GEO_TEAM, project }).project.purpose).toBe(true);
        expect(diffTemplates(SEO_GEO_TEAM, SEO_GEO_TEAM).project.purpose).toBe(false);
        expect(isEmptyDiff(diffTemplates(SEO_GEO_TEAM, { ...SEO_GEO_TEAM, project }))).toBe(false);
    });

    it("필요한 앱 · 승인 자리 · 채울 칸의 더하고 빼고 바뀐 것도 준다. 넣은 조직이 새로 설치하거나 채울 것이다", () =>
    {
        const diff = diffTemplates(SEO_GEO_TEAM, v2);

        expect(diff.apps).toEqual({ added: ["sns"], removed: [], changed: ["cms"] });
        expect(diff.approvals).toEqual({ added: [], removed: ["marketer"], changed: [] });
        expect(diff.variables).toEqual({ added: ["tone"], removed: ["language"], changed: [] });
    });
});
