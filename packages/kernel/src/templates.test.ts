import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { memoryStore, validateTemplate, type Template } from "@os-playground/agents";
import { SEO_GEO_TEAM } from "@os-playground/agents/testing/seo-geo-team";

import { kernelFor, localConfig, type KernelConfig } from "./config";
import { listSpace, readDriveFile, writeDriveFile } from "./drive";
import { createAgent, hire, updateAgent } from "./instances";
import { openProject } from "./projects";
import { forgetSessions } from "./registry";
import { purposeOf } from "./channel-purpose";
import { injectTemplate, openProjectFromTemplate, previewInjection, type Injection } from "./template-inject";
import { compareTemplateVersions, exportTeam, saveTemplate, teamTemplate, type SavedTemplate } from "./templates";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tick } from "./wake";

/**
 * 팀 템플릿(11단계). 가나 커피(A)가 꾸린 SEO/GEO 콘텐츠 팀을 뽑아 템플릿으로 저장하고, 다라 커피(B)가 그 템플릿을 넣어 같은 팀을 얻는다.
 * 창은 아직 조직이 하나지만 커널은 두 조직 사이에서 실행된다.
 *
 * A: 소유자 「가나 대표」. 팀원의 프롬프트에 채울 칸(`{{company}}` 등)을 둔 채 팀을 꾸리고 실행한다. 작성자의 정의는 배포한 뒤 v2 로 고쳤다.
 * B: 소유자 「다라 대표」, 마케터 「민지」(승인자), 디자이너 「서준」(팀 밖).
 */
const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b1";
const A_OWNER = "00000000-0000-4000-8000-0000000000a2";
const B_OWNER = "00000000-0000-4000-8000-0000000000b2";
const MINJI = "00000000-0000-4000-8000-0000000000b3";
const SEOJUN = "00000000-0000-4000-8000-0000000000b4";
const NOW = new Date("2026-11-05T05:00:00.000Z");
const VALUES = { company: "다라 커피", site: "https://dara.coffee", competitors: "가나 커피, 마바 커피", language: "English" };

let root = "";
let a: KernelConfig;
let b: KernelConfig;
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES };
const world = { authorTeam: "", templateId: "", writerAgent: "", before: "", after: "", openedInB: [] as ReadonlyArray<number> };
let draft: Template;
let saved: SavedTemplate;
let injected: Injection;

/** 본보기의 팀원 키를 뽑은 초안의 키(배포의 이름 = 역할)로 바꾼다 */
const roleOf = (key: string): string => SEO_GEO_TEAM.members.find((member) => member.key === key)?.role ?? key;

/** 조직 하나의 팀 · 정의 · 배포 · 사람의 수. 넣기 앞뒤로 견준다 */
const census = async (config: KernelConfig): Promise<string> =>
    JSON.stringify(await Promise.all([config.store.listTeams(config.tenantId), config.store.listAgents(config.tenantId), config.store.listInstances(config.tenantId), config.store.listMembers(config.tenantId)]));

/** A 가 템플릿 본보기의 팀원과 프레임으로 팀을 꾸린다. 기억과 프로젝트 파일도 남긴다. 뽑을 때 담기지 않아야 하는 것이다 */
const buildAuthorTeam = async (): Promise<void> =>
{
    const team = await createTeam("콘텐츠 팀", a, NOW, { purpose: SEO_GEO_TEAM.purpose });
    const teamId = team?.id ?? "";

    for (const member of SEO_GEO_TEAM.members)
    {
        const agent = await createAgent(member.agent, a, NOW);
        const schedule = SEO_GEO_TEAM.schedules.find((row) => row.member === member.key);
        const deployment = await hire(agent.id, {
            name: member.role,
            agentVersion: 1,
            ...(schedule === undefined ? {} : { initialMessage: schedule.message, schedule: { type: "cron", expression: schedule.expression, timezone: schedule.timezone } }),
            ...(member.budgetUsd === undefined ? {} : { budgetUsd: member.budgetUsd }),
        }, a, NOW);

        await addTeamMember(teamId, { type: "instance", instanceId: deployment?.id ?? "" }, a, NOW);

        if (member.key === SEO_GEO_TEAM.lead)
        {
            await setTeamLead(teamId, deployment?.id ?? null, a);
        }

        if (member.key === "writer")
        {
            world.writerAgent = agent.id;
            await a.store.writeMemory(A, deployment?.memoryStoreId ?? "", { id: crypto.randomUUID(), path: "독자.md", content: "독자는 30대 직장인이다", actor: { type: "user_actor", userId: A_OWNER }, now: NOW.toISOString() });
        }
    }

    for (const file of SEO_GEO_TEAM.space)
    {
        await writeDriveFile({ kind: "team", teamId }, file, { type: "user_actor", userId: A_OWNER }, a, NOW);
    }

    const campaign = await openProject({ name: "가을 캠페인", teamIds: [], originTeamId: teamId }, a, NOW);

    await writeDriveFile({ kind: "project", projectId: campaign.kind === "opened" ? campaign.project.id : "" }, { path: "원고/가을.md", content: "가을 원고 초안" }, { type: "user_actor", userId: A_OWNER }, a, NOW);
    await updateAgent(world.writerAgent, { ...SEO_GEO_TEAM.members[2]!.agent, system: "배포한 뒤에 고친 프롬프트" }, 1, a, NOW);

    world.authorTeam = teamId;
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-templates-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));

    const store = memoryStore();
    const base = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);

    // ⚠ 넣는 사람(다라 대표)은 두 조직의 구성원이다. 템플릿은 A 에서 읽고 B 에 넣는다. 구성원이 아닌 조직에는 넣지 못한다(12단계)
    a = { ...base, store, tenantId: A, principal: { kind: "person", userId: B_OWNER, role: "member", name: "다라 대표" } };
    b = { ...base, store, tenantId: B, principal: { kind: "person", userId: B_OWNER, role: "owner", name: "다라 대표" } };
    await store.ensureTenant({ id: A, name: "가나 커피" });
    await store.ensureTenant({ id: B, name: "다라 커피" });
    await store.ensureMember(A, { userId: A_OWNER, role: "owner", name: "가나 대표" });
    await store.ensureMember(B, { userId: B_OWNER, role: "owner", name: "다라 대표" });
    await store.ensureMember(B, { userId: MINJI, role: "member", name: "민지" });
    await store.ensureMember(B, { userId: SEOJUN, role: "member", name: "서준" });
    await store.ensureMember(A, { userId: B_OWNER, role: "member", name: "다라 대표" });

    await buildAuthorTeam();
    draft = await exportTeam(world.authorTeam, a) ?? SEO_GEO_TEAM;
    const project = { ...SEO_GEO_TEAM.project, schedules: SEO_GEO_TEAM.project.schedules.map((schedule) => ({ ...schedule, member: roleOf(schedule.member) })) };

    saved = await saveTemplate({ ...draft, apps: SEO_GEO_TEAM.apps, approvals: SEO_GEO_TEAM.approvals, project, variables: SEO_GEO_TEAM.variables }, {}, a, NOW);
    world.templateId = saved.kind === "saved" ? saved.template.id : "";
    world.before = await census(a);
    injected = await injectTemplate({ templateId: world.templateId, version: 1, tenantId: B, values: VALUES, approvers: { marketer: MINJI }, by: B_OWNER }, a, NOW);
    world.after = await census(a);
    // 넣은 직후 B 의 세션 수와 배포마다의 실행 수. 뒤의 테스트가 일정을 실행하기 전에 잰다
    world.openedInB = [(await b.store.listSessions(B)).length, ...await Promise.all((await b.store.listInstances(B)).map(async (deployment) => (await b.store.listRuns(B, deployment.id)).length))];
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_WORKSPACES", previous.workspaces], ["KERNEL_HOMES", previous.homes]] as const)
    {
        if (value === undefined)
        {
            delete process.env[name];
        }
        else
        {
            process.env[name] = value;
        }
    }
});

const teamB = (): string => (injected.kind === "injected" ? injected.team.id : "");

describe("팀 뽑기와 저장", () =>
{
    it("팀을 뽑으면 팀원의 정의는 배포가 고정한 버전으로, 팀장 · 일정과 첫 메시지 · 지금 팀 공간의 파일은 그대로 담기고, 기억 · 프로젝트 파일은 담기지 않는다", () =>
    {
        expect(draft.members.map((member) => [member.key, member.definitionVersion])).toEqual(SEO_GEO_TEAM.members.map((member) => [member.role, 1]));
        expect(draft.members[2]?.agent).toEqual(SEO_GEO_TEAM.members[2]?.agent);
        expect(draft).toMatchObject({ name: "콘텐츠 팀", lead: "콘텐츠 기획자", apps: [], approvals: [], variables: [], project: { folders: [], files: [], schedules: [] } });
        expect(draft.members[4]).toMatchObject({ role: "발행 담당", budgetUsd: 2 });
        expect(draft.schedules).toEqual(SEO_GEO_TEAM.schedules.map((schedule) => ({ ...schedule, member: roleOf(schedule.member) })));
        expect(draft.space).toEqual(SEO_GEO_TEAM.space);
        expect(JSON.stringify(draft)).not.toMatch(/독자는 30대 직장인이다|가을 원고 초안|배포한 뒤에 고친 프롬프트/);
    });

    it("뽑은 초안은 검사를 지나고, 채울 칸 · 승인 자리 · 필요한 앱 · 프로젝트 템플릿을 더해 저장하면 버전 1 이다", () =>
    {
        expect(validateTemplate(draft)).toEqual([]);
        expect(saved).toMatchObject({ kind: "saved", template: { tenantId: A, version: 1, content: { variables: SEO_GEO_TEAM.variables } } });
    });

    it("팀에서 뽑은 템플릿은 그 팀의 목적을 담는다. 목적이 빈 팀의 초안에는 목적 칸이 없다", async () =>
    {
        const quiet = await createTeam("조용한 팀", a, NOW);

        expect(draft.purpose).toBe("{{company}}의 글이 검색과 AI 답변에 함께 잡히도록 매주 기획하고 쓰고 발행해요.");
        expect(Object.hasOwn(await exportTeam(quiet?.id ?? "", a) ?? { purpose: "뽑지 못했다" }, "purpose")).toBe(false);
    });

    it("검사를 지나지 못한 초안은 저장하지 않고, 없는 템플릿에는 새 버전을 저장하지 못한다", async () =>
    {
        expect(await saveTemplate({ ...draft, lead: "ghost" }, {}, a)).toEqual({ kind: "invalid", issues: [{ kind: "unknown_lead", at: "lead" }] });
        expect(await saveTemplate(draft, { templateId: crypto.randomUUID() }, a)).toEqual({ kind: "unknown_template" });
    });
});

describe("다른 조직에 넣기", () =>
{
    it("템플릿을 두 번째 조직에 넣으면 그 조직에 팀원 여섯과 팀장이 서고, 채운 값이 정의의 프롬프트에 들어간다", async () =>
    {
        const team = await b.store.getTeam(B, teamB());
        const deployments = await b.store.listInstances(B);
        const researcher = deployments.find((deployment) => deployment.name === "키워드 리서처");

        expect(injected).toMatchObject({ kind: "injected", team: { name: "콘텐츠 팀", tenantId: B } });
        expect(team?.members.filter((member) => member.type === "instance").length).toBe(6);
        expect(team?.leadInstanceId).toBe(deployments.find((deployment) => deployment.name === "콘텐츠 기획자")?.id);
        expect((await b.store.getAgent(B, researcher?.agentId ?? ""))?.config.system).toBe(
            "당신은 다라 커피의 키워드 리서처입니다. https://dara.coffee 가 다루는 주제에서 검색량이 오르는 키워드와 AI 답변에 자주 나오는 질문을 찾고, 경쟁사(가나 커피, 마바 커피)가 이미 잡은 키워드는 따로 표시하세요. 결과는 English로 씁니다.",
        );
    });

    it("팀 일정은 넣은 조직의 배포에 활성으로 걸려 그 시각에 실행하고, 배포는 새 정의의 1 버전을 고정한다", async () =>
    {
        const deployments = await b.store.listInstances(B);
        const researcher = deployments.find((deployment) => deployment.name === "키워드 리서처");
        const mondayNine = new Date("2026-11-09T00:00:30.000Z");

        expect(researcher).toMatchObject({ status: "active", agentVersion: 1, schedule: { type: "cron", expression: "0 9 * * 1", timezone: "Asia/Seoul" }, initialMessage: "이번 주 다라 커피 키워드 후보 스무 개를 찾아 팀 공간에 정리해 주세요." });
        expect(deployments.filter((deployment) => deployment.schedule !== undefined).map((deployment) => deployment.name)).toEqual(["키워드 리서처", "콘텐츠 기획자", "성과 분석가"]);
        expect((await tick(b, mondayNine)).map((run) => [run.deploymentId, run.trigger, run.status])).toEqual([[researcher?.id, "schedule", "succeeded"]]);
    });

    it("넣은 조직의 팀 공간에는 채운 값으로 템플릿 파일이 서고, 넣은 사람이 첫 버전을 쓴 것으로 남는다", async () =>
    {
        const scope = { kind: "team", teamId: teamB() } as const;
        const guide = await readDriveFile(scope, "브랜드-톤-가이드.md", { type: "user_actor", userId: MINJI }, b);

        expect((await listSpace(scope, { type: "user_actor", userId: B_OWNER }, b))?.map((entry) => entry.path)).toEqual(["브랜드-톤-가이드.md", "체크리스트/GEO-점검표.md"]);
        expect(guide).toMatchObject({ version: 1, author: { type: "user_actor", userId: B_OWNER } });
        expect(guide?.content).toContain("# 다라 커피 브랜드 톤 가이드\n\n- 언어: English");
    });

    it("승인자는 넣은 조직의 사람으로 팀에 들고, 팀은 넣은 템플릿의 버전 · 채운 값 · 승인자 · 팀원의 배포를 기억한다", async () =>
    {
        const link = await teamTemplate(teamB(), b);

        expect((await b.store.getTeam(B, teamB()))?.members.filter((member) => member.type === "user")).toMatchObject([{ userId: MINJI }]);
        expect(link).toMatchObject({ source: { tenantId: A, templateId: world.templateId, version: 1 }, values: VALUES, approvers: [{ slot: "marketer", userId: MINJI }] });
        expect(link?.members.map((member) => member.key)).toEqual(SEO_GEO_TEAM.members.map((member) => member.role));
    });

    it("넣은 결과에는 팀원마다 올릴 배포와 함께 소개가 팀장부터 실리고 팀 공간에 쓴 템플릿 파일이 실린다. 넣는 동안 세션도 실행도 열지 않는다", async () =>
    {
        const deployments = await b.store.listInstances(B);
        const introductions = injected.kind === "injected" ? injected.introductions : [];

        expect(introductions.map((row) => [row.name, row.lead, deployments.find((deployment) => deployment.id === row.instanceId)?.name])).toEqual([
            ["콘텐츠 기획자", true, "콘텐츠 기획자"],
            ...SEO_GEO_TEAM.members.filter((member) => member.key !== "planner").map((member) => [member.agent.name, false, member.role]),
        ]);
        expect(introductions[0]).toMatchObject({ role: "콘텐츠 기획자", line: "키워드로 이번 주의 글감과 브리프를 정하고 팀에 일을 나눈다" });
        expect(injected).toMatchObject({ files: ["브랜드-톤-가이드.md", "체크리스트/GEO-점검표.md"] });
        expect(world.openedInB).toEqual([0, 0, 0, 0, 0, 0, 0]);
    });

    it("넣기 전에 세운 계획은 넣은 결과와 같은 팀원 · 소개 · 빠진 앱을 보이고, 아무것도 만들지 않는다", async () =>
    {
        const before = await census(b);
        const request = { templateId: world.templateId, version: 1, tenantId: B, values: VALUES, approvers: { marketer: MINJI }, by: B_OWNER, teamName: "다라 콘텐츠 팀" };
        const preview = await previewInjection(request, a);

        expect(preview).toMatchObject({ kind: "planned", team: { name: "다라 콘텐츠 팀" }, lead: "콘텐츠 기획자", missingApps: [{ appId: "search-console" }, { appId: "cms" }] });
        expect(preview.kind === "planned" ? preview.introductions.map((row) => row.name) : []).toEqual(injected.kind === "injected" ? injected.introductions.map((row) => row.name) : ["넣지 못했다"]);
        expect(await previewInjection({ ...request, values: {} }, a)).toMatchObject({ kind: "invalid", issues: [{ kind: "missing_value", at: "variables.company" }, { kind: "missing_value", at: "variables.site" }] });
        expect(await previewInjection({ ...request, version: 9 }, a)).toEqual({ kind: "unknown_template" });
        expect(await census(b)).toBe(before);
    });

    it("설치하지 않은 앱은 빠진 앱으로 알리고, 선언하지 않은 자리표시는 그대로 두고 알린다", () =>
    {
        expect(injected).toMatchObject({
            missingApps: [{ appId: "search-console", installed: false }, { appId: "cms", installed: false }],
            unknownPlaceholders: [{ name: "키워드", at: "project/브리프.md" }],
        });
    });

    it("넣어도 템플릿을 만든 조직은 그대로다. 팀 · 정의 · 배포 · 사람이 늘지 않고, 넣은 팀은 만든 조직에서 보이지 않는다", async () =>
    {
        expect(world.after).toBe(world.before);
        expect(await a.store.getTeam(A, teamB())).toBeUndefined();
        expect(await teamTemplate(world.authorTeam, a)).toBeUndefined();
    });

    it("필수 칸을 비우거나 그 조직 밖의 사람을 승인자로 선택하면 아무것도 만들지 않고 이유를 모두 돌려준다", async () =>
    {
        const before = await census(b);

        expect(await injectTemplate({ templateId: world.templateId, version: 1, tenantId: B, values: { site: "https://dara.coffee" }, approvers: { marketer: A_OWNER }, by: B_OWNER }, a, NOW)).toEqual({
            kind: "invalid",
            issues: [{ kind: "missing_value", at: "variables.company" }, { kind: "approver_outside", at: "approvals.marketer" }],
        });
        expect(await census(b)).toBe(before);
    });

    it("없는 템플릿이나 없는 버전은 넣지 못하고, 다른 조직의 설정으로는 그 템플릿을 찾지 못한다", async () =>
    {
        const request = { templateId: world.templateId, version: 9, tenantId: B, values: VALUES, approvers: { marketer: MINJI }, by: B_OWNER };

        expect(await injectTemplate(request, a, NOW)).toEqual({ kind: "unknown_template" });
        expect(await injectTemplate({ ...request, version: 1 }, b, NOW)).toEqual({ kind: "unknown_template" });
    });
});

describe("넣은 팀의 목적", () =>
{
    const request = { version: 1, tenantId: B, values: VALUES, approvers: { marketer: MINJI }, by: B_OWNER };

    it("템플릿을 넣으면 만든 팀의 목적이 칸을 채운 글로 선다", async () =>
    {
        expect(await purposeOf({ kind: "team", teamId: teamB() }, b)).toBe("다라 커피의 글이 검색과 AI 답변에 함께 잡히도록 매주 기획하고 쓰고 발행해요.");
        expect((await teamTemplate(teamB(), b))?.content.project.purpose).toBe("https://dara.coffee 에 이번 달 올릴 글을 기획하고 발행해요.");
    });

    it("칸을 채워 200자를 넘으면 계획 보기에서 알리고 넣지 않는다", async () =>
    {
        const before = await census(b);
        const long = { ...request, templateId: world.templateId, values: { ...VALUES, company: "다".repeat(190) } };

        expect(await previewInjection(long, a)).toEqual({ kind: "invalid", issues: [{ kind: "purpose_overflow", at: "purpose" }] });
        expect(await injectTemplate(long, a, NOW)).toEqual({ kind: "invalid", issues: [{ kind: "purpose_overflow", at: "purpose" }] });
        expect(await census(b)).toBe(before);
    });

    it("목적 없는 지난 버전의 템플릿도 넣어지고, 넣은 팀과 그 템플릿으로 연 프로젝트의 목적은 빈 글이다", async () =>
    {
        const v1 = saved.kind === "saved" ? saved.template.content : draft;
        const { purpose: _purpose, ...older } = v1;
        const { purpose: _project, ...project } = v1.project;
        const legacy = await saveTemplate({ ...older, project }, {}, a, NOW);
        const put = await injectTemplate({ ...request, templateId: legacy.kind === "saved" ? legacy.template.id : "", teamName: "지난 버전 팀" }, a, NOW);
        const teamId = put.kind === "injected" ? put.team.id : "";
        const opened = await openProjectFromTemplate(teamId, "지난 버전 프로젝트", B_OWNER, b, NOW);

        expect(put).toMatchObject({ kind: "injected", team: { name: "지난 버전 팀", purpose: "" } });
        expect(opened).toMatchObject({ kind: "opened", project: { purpose: "" } });
    });
});

describe("새 버전과 올리기", () =>
{
    it("템플릿에 새 버전을 저장해도 넣은 팀은 v1 을 실행하고, 두 버전의 차이는 더하고 뺀 팀원 · 바뀐 프롬프트 · 일정 · 템플릿 파일을 준다", async () =>
    {
        const v1 = saved.kind === "saved" ? saved.template.content : draft;
        const writer = v1.members[2]!;
        const v2: Template = {
            ...v1,
            members: [...v1.members.slice(0, 2), { ...writer, agent: { ...writer.agent, system: "문단은 세 줄을 넘기지 마세요." } }, ...v1.members.slice(3, 5), { ...v1.members[1]!, key: "소셜 담당", role: "소셜 담당" }],
            schedules: [{ ...v1.schedules[0]!, expression: "0 8 * * 1" }, v1.schedules[1]!, { member: "소셜 담당", expression: "0 12 * * 3", timezone: "Asia/Seoul", message: "이번 주 소셜 글을 써 주세요." }],
            space: [...v1.space, { path: "소셜-가이드.md", content: "# {{company}} 소셜 가이드\n" }],
            // 뺀 분석가를 가리키던 프로젝트 일정도 함께 뺀다. 남겨 두면 없는 팀원을 가리켜 저장하지 못한다
            project: { ...v1.project, schedules: [] },
        };

        expect(await saveTemplate(v2, { templateId: world.templateId, expectedVersion: 1 }, a, NOW)).toMatchObject({ kind: "saved", template: { version: 2 } });
        expect(await saveTemplate({ ...v2, name: "늦은 고침" }, { templateId: world.templateId, expectedVersion: 1 }, a, NOW)).toEqual({ kind: "conflict", current: 2 });
        expect((await teamTemplate(teamB(), b))?.source.version).toBe(1);
        expect(await compareTemplateVersions(world.templateId, 1, 2, a)).toMatchObject({
            members: { added: ["소셜 담당"], removed: ["성과 분석가"], changed: [{ key: "작성자", fields: ["agent"] }] },
            schedules: { added: ["소셜 담당"], removed: ["성과 분석가"], changed: ["키워드 리서처"] },
            space: { added: ["소셜-가이드.md"], removed: [], changed: [] },
            project: { schedules: { added: [], removed: ["성과 분석가 0 18 * * 5 Asia/Seoul"], changed: [] } },
        });
        expect(await compareTemplateVersions(world.templateId, 1, 3, a)).toBeUndefined();
    });
});

describe("템플릿으로 프로젝트 열기", () =>
{
    const minjiOf = (): KernelConfig => kernelFor(B, { kind: "person", userId: MINJI, role: "member", name: "민지" }, b);

    it("팀의 템플릿으로 연 프로젝트에는 폴더와 채운 템플릿 파일이 서고, 첫 메시지는 프로젝트 채널 본문에 서서 코디네이터(팀장)의 채널 세션이 받는다", async () =>
    {
        const minji = kernelFor(B, { kind: "person", userId: MINJI, role: "member", name: "민지" }, b);
        const opened = await openProjectFromTemplate(teamB(), "11월 콘텐츠", MINJI, minji, NOW);
        const project = opened.kind === "opened" ? opened.project : undefined;
        const scope = { kind: "project", projectId: project?.id ?? "" } as const;
        const lead = (await b.store.getTeam(B, teamB()))?.leadInstanceId;

        expect(opened).toMatchObject({ kind: "opened", files: ["리서치/.keep", "원고/.keep", "보고서/.keep", "브리프.md"], threadId: expect.any(String) });
        expect(project).toMatchObject({ name: "11월 콘텐츠", originTeamId: teamB(), coordinator: { type: "instance", instanceId: lead } });
        expect(project?.messages).toEqual([]);
        expect((await b.store.listChannelMessages(B, scope)).map((message) => [message.id, message.text])).toEqual([[opened.kind === "opened" ? opened.threadId : "", "https://dara.coffee 에 이번 달에 올릴 글의 계획을 세워 주세요. 팀 공간의 브랜드 톤 가이드를 먼저 읽어 주세요."]]);
        expect((await b.store.listSessions(B, { instanceId: lead ?? "" })).map((session) => session.header.channel?.key)).toEqual([`project:${project?.id ?? ""}`]);
        expect((await readDriveFile(scope, "브리프.md", { type: "user_actor", userId: B_OWNER }, b))?.content).toBe("# 다라 커피 콘텐츠 브리프\n\n- 키워드: {{키워드}}\n- 사이트: https://dara.coffee\n- 독자가 묻는 질문:\n");
    });

    it("팀의 템플릿으로 연 프로젝트의 목적은 넣을 때 프로젝트 템플릿의 목적에 칸을 채운 글이다", async () =>
    {
        // ⚠ 팀장은 민지가 연 프로젝트를 맡고 있어 민지만 그 팀장으로 프로젝트를 더 연다(배포 하나는 한 사람의 프로젝트들만 맡는다, 2026-11-18)
        const opened = await openProjectFromTemplate(teamB(), "1월 콘텐츠", MINJI, minjiOf(), NOW);

        expect(opened).toMatchObject({ kind: "opened", project: { purpose: "https://dara.coffee 에 이번 달 올릴 글을 기획하고 발행해요." } });
    });

    it("프로젝트 템플릿의 일정은 팀원의 배포를 가리켜 돌려준다. 프로젝트의 일정을 둘 자리가 아직 없어 걸지는 않는다", async () =>
    {
        const opened = await openProjectFromTemplate(teamB(), "12월 콘텐츠", MINJI, minjiOf(), NOW);
        const analyst = (await b.store.listInstances(B)).find((deployment) => deployment.name === "성과 분석가");

        expect(opened).toMatchObject({ kind: "opened", schedules: [{ instanceId: analyst?.id, expression: "0 18 * * 5", timezone: "Asia/Seoul", message: "이 프로젝트의 주간 성과를 보고서 폴더에 정리해 주세요." }] });
        expect(analyst?.schedule).toEqual({ type: "cron", expression: "0 17 * * 5", timezone: "Asia/Seoul" });
    });

    it("팀장이 다른 사람이 만든 프로젝트를 맡고 있으면 그 팀의 템플릿으로 프로젝트를 열지 않는다 — 그 배포의 턴이 만든 사람의 연결로 돌지 않게 된다(보안 리뷰 2026-11-18)", async () =>
    {
        const projects = (await b.store.listProjects(B)).length;

        expect(await openProjectFromTemplate(teamB(), "소유자의 프로젝트", B_OWNER, b, NOW)).toEqual({ kind: "coordinator_taken" });
        expect((await b.store.listProjects(B)).length).toBe(projects);
    });

    it("템플릿 없이 만든 팀은 템플릿으로 프로젝트를 열지 않고, 그 팀의 공간에 쓰지 못하는 사람과 호출한 사람이 아닌 사람의 이름으로는 열지 못한다", async () =>
    {
        const projects = (await b.store.listProjects(B)).length;

        expect(await openProjectFromTemplate(world.authorTeam, "겨울 캠페인", A_OWNER, a, NOW)).toEqual({ kind: "no_template" });
        expect(await openProjectFromTemplate(teamB(), "몰래 연 프로젝트", SEOJUN, kernelFor(B, { kind: "person", userId: SEOJUN, role: "member", name: "서준" }, b), NOW)).toEqual({ kind: "denied" });
        expect(await openProjectFromTemplate(teamB(), "남의 이름으로 연 프로젝트", MINJI, b, NOW)).toEqual({ kind: "denied" });
        expect(await openProjectFromTemplate(crypto.randomUUID(), "유령", B_OWNER, b, NOW)).toEqual({ kind: "unknown_team" });
        expect((await b.store.listProjects(B)).length).toBe(projects);
    });

    it("팀장이 없는 팀은 템플릿으로 프로젝트를 열지 않는다. 코디네이터를 맡을 에이전트가 없기 때문이다", async () =>
    {
        const projects = (await b.store.listProjects(B)).length;
        const lead = (await b.store.getTeam(B, teamB()))?.leadInstanceId ?? "";

        await b.store.setTeamLead(B, teamB(), null);

        expect(await openProjectFromTemplate(teamB(), "팀장 없는 프로젝트", B_OWNER, b, NOW)).toEqual({ kind: "no_lead" });
        expect((await b.store.listProjects(B)).length).toBe(projects);

        await b.store.setTeamLead(B, teamB(), lead);
    });
});
