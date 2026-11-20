import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { decodeTemplate, sameTemplate, templateOutcome, validateTemplate, type Template } from "./template";
import { SEO_GEO_TEAM } from "./testing/seo-geo-team";

/**
 * 팀 템플릿의 검사(11단계). 다른 조직이 넣어 바로 실행되는 팀을 만들 수 있는 템플릿인지 저장하기 전에 가린다.
 * 검사는 모든 문제를 한 번에 돌려준다. 저장 화면이 고칠 곳을 한꺼번에 보여 주기 위해서다.
 */
const kinds = (template: Template): ReadonlyArray<string> => validateTemplate(template).map((issue) => `${issue.kind} ${issue.at}`);

const member = SEO_GEO_TEAM.members[0];

describe("템플릿의 검사", () =>
{
    it("SEO/GEO 콘텐츠 팀 템플릿은 검사를 지나고, 저장된 모양 그대로 다시 읽힌다", () =>
    {
        expect(validateTemplate(SEO_GEO_TEAM)).toEqual([]);
        expect(Option.getOrUndefined(decodeTemplate(JSON.parse(JSON.stringify(SEO_GEO_TEAM))))).toEqual(SEO_GEO_TEAM);
        expect(Option.isNone(decodeTemplate({ ...SEO_GEO_TEAM, apps: [{ appId: "cms", permissions: ["posts.write"] }] }))).toBe(true);
    });

    it("이름이 비거나 팀원이 없으면 지나지 못한다. 넣어도 일할 에이전트가 없는 팀이 선다", () =>
    {
        const { lead: _lead, ...leaderless } = SEO_GEO_TEAM;

        expect(kinds({ ...leaderless, name: " ", members: [], schedules: [], project: { ...SEO_GEO_TEAM.project, schedules: [] } })).toEqual(["empty_name name", "no_members members"]);
    });

    it("팀원의 키는 비지 않고 겹치지 않는다. 팀장과 일정이 팀원을 키로 가리키기 때문이다", () =>
    {
        const twin = { ...SEO_GEO_TEAM.members[1], key: "researcher" } as Template["members"][number];

        expect(kinds({ ...SEO_GEO_TEAM, members: [...SEO_GEO_TEAM.members, twin, { ...twin, key: "" }] }))
            .toEqual(expect.arrayContaining(["duplicate_member members.researcher", "empty_key members[7]"]));
    });

    it("팀장과 팀 · 프로젝트의 일정은 템플릿의 팀원을 가리킨다", () =>
    {
        const ghost = { member: "ghost", expression: "0 9 * * 1", timezone: "Asia/Seoul", message: "일해 주세요" };

        expect(kinds({ ...SEO_GEO_TEAM, lead: "ghost", schedules: [ghost], project: { ...SEO_GEO_TEAM.project, schedules: [ghost] } }))
            .toEqual(["unknown_lead lead", "unknown_member schedules.ghost", "unknown_member project.schedules[0]"]);
    });

    it("한 팀원의 팀 일정은 하나이고, 일정이 있는 팀원은 첫 메시지를 따로 두지 않는다. 고용한 에이전트 하나가 일정 하나와 첫 메시지 하나를 들기 때문이다", () =>
    {
        const again = { member: "researcher", expression: "0 9 * * 3", timezone: "Asia/Seoul", message: "수요일에도 찾아 주세요" };
        const talkative = { ...member, initialMessage: "안녕하세요" } as Template["members"][number];

        expect(kinds({ ...SEO_GEO_TEAM, schedules: [...SEO_GEO_TEAM.schedules, again] })).toEqual(["duplicate_schedule schedules.researcher"]);
        expect(kinds({ ...SEO_GEO_TEAM, members: [talkative, ...SEO_GEO_TEAM.members.slice(1)] })).toEqual(["message_twice members.researcher"]);
    });

    it("일정은 고용한 에이전트의 일정과 같은 규칙의 cron · IANA 시간대와 비지 않은 말을 둔다", () =>
    {
        const broken = { member: "researcher", expression: "0 25 * * 1", timezone: "Seoul", message: " " };

        expect(kinds({ ...SEO_GEO_TEAM, schedules: [broken] })).toEqual(["invalid_cron schedules.researcher", "invalid_timezone schedules.researcher", "empty_message schedules.researcher"]);
    });

    it("팀 공간의 프레임과 프로젝트 템플릿의 경로는 드라이브의 경로 규칙을 따르고 겹치지 않으며, 파일은 1MB 를 넘지 않는다", () =>
    {
        const space = [{ path: "../밖.md", content: "" }, { path: "a.md", content: "하나" }, { path: "a.md", content: "둘" }, { path: "큰.md", content: "a".repeat(1024 * 1024 + 1) }];

        expect(kinds({ ...SEO_GEO_TEAM, space, project: { ...SEO_GEO_TEAM.project, folders: ["/원고"], files: [{ path: "원고/", content: "" }] } }))
            .toEqual(["invalid_path space/../밖.md", "duplicate_path space/a.md", "too_large space/큰.md", "invalid_path project.folders//원고", "invalid_path project/원고/"]);
    });

    it("채울 칸의 이름은 자리표시에 쓸 수 있는 글자이고 겹치지 않는다. 선택하는 칸은 선택할 것을 두고, 기본값은 그 칸의 규칙을 지난다", () =>
    {
        const variables: Template["variables"] = [
            { name: "회사 이름", label: "회사", kind: "text", required: true },
            { name: "site", label: "사이트", kind: "url", required: true, default: "주소 아님" },
            { name: "site", label: "사이트", kind: "url", required: false },
            { name: "tone", label: "말투", kind: "choice", required: true },
            { name: "lang", label: "언어", kind: "choice", required: true, options: ["한국어"], default: "English" },
            { name: "회사_이름", label: "회사", kind: "text", required: true },
        ];

        expect(kinds({ ...SEO_GEO_TEAM, variables })).toEqual([
            "invalid_variable_name variables.회사 이름",
            "invalid_default variables.site",
            "duplicate_variable variables.site",
            "missing_options variables.tone",
            "invalid_default variables.lang",
        ]);
    });

    it("필요한 앱은 앱 매니페스트의 번호 규칙을 따르고, 승인 자리와 필요한 앱은 겹치지 않으며, 예산은 0 보다 크고 정의의 버전 번호는 1 부터다", () =>
    {
        const broke = { ...member, budgetUsd: 0, definitionVersion: 0 } as Template["members"][number];

        expect(kinds({
            ...SEO_GEO_TEAM,
            members: [broke, ...SEO_GEO_TEAM.members.slice(1)],
            approvals: [...SEO_GEO_TEAM.approvals, { key: "marketer", label: "또 마케터" }],
            apps: [...SEO_GEO_TEAM.apps, { appId: "cms", permissions: [] }, { appId: "Search_Console", permissions: [] }],
        })).toEqual(["invalid_budget members.researcher", "invalid_version members.researcher", "duplicate_app apps.cms", "invalid_app_id apps.Search_Console", "duplicate_approval approvals.marketer"]);
    });
});

describe("템플릿의 목적", () =>
{
    it("팀과 프로젝트 템플릿의 목적은 200자까지이고, 넘으면 그 자리를 알린다. 앞뒤 빈칸은 세지 않는다", () =>
    {
        const long = "가".repeat(201);

        expect(kinds({ ...SEO_GEO_TEAM, purpose: ` ${"가".repeat(200)} ` })).toEqual([]);
        expect(kinds({ ...SEO_GEO_TEAM, purpose: long, project: { ...SEO_GEO_TEAM.project, purpose: long } })).toEqual(["purpose_too_long purpose", "purpose_too_long project.purpose"]);
    });

    it("목적 없는 지난 버전의 템플릿도 검사를 지나고 그 모양 그대로 읽힌다", () =>
    {
        const { purpose: _purpose, ...older } = SEO_GEO_TEAM;
        const { purpose: _project, ...project } = SEO_GEO_TEAM.project;
        const legacy: Template = { ...older, project };

        expect(validateTemplate(legacy)).toEqual([]);
        expect(Option.getOrUndefined(decodeTemplate(JSON.parse(JSON.stringify(legacy))))).toEqual(legacy);
    });
});

describe("템플릿의 버전", () =>
{
    const current = { templateId: "t", version: 2, content: SEO_GEO_TEAM, createdAt: "2026-11-05T00:00:00.000Z" };

    it("바꾸면 다음 버전이 서고, 칸의 차례만 다른 같은 템플릿은 지금 버전을 그대로 둔다", () =>
    {
        const { variables, ...rest } = SEO_GEO_TEAM;
        const reordered: Template = { variables, ...rest };

        expect(sameTemplate(SEO_GEO_TEAM, reordered)).toBe(true);
        expect(templateOutcome(current, reordered)).toEqual({ kind: "unchanged" });
        expect(templateOutcome(current, { ...SEO_GEO_TEAM, name: "콘텐츠 팀" })).toEqual({ kind: "created", version: 3 });
    });

    it("버전을 주고 저장하면 지금 버전과 다를 때 같은 내용이어도 거절한다. 남이 먼저 올린 버전을 덮지 않는다", () =>
    {
        expect(templateOutcome(current, SEO_GEO_TEAM, 1)).toEqual({ kind: "conflict", current: 2 });
    });
});
