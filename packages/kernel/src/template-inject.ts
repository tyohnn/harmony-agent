import { canWrite, planInjection, type InjectionPlan, type InstalledApp, type Introduction, type MissingApp, type Placeholder, type Project, type Roster, type SpaceScope, type Team, type TeamTemplate, type TemplateIssue, type TemplateValues } from "@os-playground/agents";

import { grantedPermissionsOf } from "./app-consent";
import { listApps } from "./apps";
import { kernelFor, personOf, type KernelConfig } from "./config";
import { writeDriveFile } from "./drive";
import { createAgent, hire } from "./instances";
import { openProject, tellCoordinator } from "./projects";
import { addTeamMember, createTeam, setTeamLead } from "./teams";

/**
 * 템플릿을 조직에 넣고(`injectTemplate`), 팀의 프로젝트 템플릿으로 새 프로젝트를 연다(`openProjectFromTemplate`). 11단계.
 * 넣기 전에 무엇이 생기는지는 같은 계획으로 미리 보인다(`previewInjection`).
 *
 * ⚠ **무엇을 만들지는 도메인의 `planInjection` 이 정하고, 이 파일은 그 계획을 지금 있는 커널 함수로 만든다.** 팀 만들기(팀 공간이
 *    함께 선다) · 정의 만들기 · 고용 · 팀원 · 팀장 · 드라이브 쓰기를 넣는 조직의 설정으로 호출한다. 그래서 그 함수들이 지키는 것
 *    (일정의 cron · 시간대, 배포는 활성으로 선다, 드라이브의 `canWrite`)이 그대로 걸린다.
 * ⚠ **템플릿은 호출한 설정의 조직(만든 조직)에서 읽고, 만드는 것은 모두 넣는 조직에 둔다.** 넣는 조직이 만든 조직과 같아도 된다.
 *    만든 조직의 팀 · 정의 · 배포는 건드리지 않는다.
 * ⚠ 넣는 동안 하나라도 실패하면 거기서 던진다. 계획이 판정을 미리 지났으므로 일어나지 않아야 하는 일이고, 여러 커널 함수를 한
 *    트랜잭션으로 묶지 못해 앞에서 만든 것은 남는다.
 * ⚠ **넣는 조직은 호출한 사람이 구성원인 조직이어야 한다(12단계).** 넣는 조직의 설정은 그 조직에서의 역할로 다시 세우고, 넣는 사람(`by`)은
 *    호출한 사람이다. 구성원이 아닌 조직이면 아무것도 만들지 않고 `not_member` 다. 설치한 앱은 넣는 조직의 것으로 견준다.
 * ⚠ **만든 팀의 목적은 계획이 채운 글이다.** 칸을 채워 200자를 넘으면 계획이 서지 않아 아무것도 만들지 않는다. 템플릿으로 연 프로젝트의
 *    목적도 넣을 때 채운 프로젝트 템플릿의 목적이다(`openProjectFromTemplate`).
 * ⚠ **넣는 동안 세션을 열지 않는다.** 배포는 활성으로 서서 일정이 오면 깨지만, 팀원의 소개는 결과에 싣기만 하고 팀 채널에 올리는
 *    일은 뒤의 화면이 한다.
 */
export interface InjectionRequest
{
    readonly templateId: string;
    readonly version: number;
    /** 넣는 조직 */
    readonly tenantId: string;
    readonly values: TemplateValues;
    /** 승인 자리의 키마다 넣는 조직의 사람 */
    readonly approvers: Readonly<Record<string, string>>;
    /** 넣는 사람. 넣는 조직의 소유자이거나 승인자로 팀에 드는 사람이다 */
    readonly by: string;
    readonly teamName?: string;
}

export type Injection =
    | {
        readonly kind: "injected";
        readonly team: Team;
        readonly link: TeamTemplate;
        /** 팀 공간에 쓴 템플릿 파일의 경로 */
        readonly files: ReadonlyArray<string>;
        /** 팀 채널에 올릴 팀원의 소개. 팀장부터이고, 올릴 배포를 함께 적는다. 아직 아무도 올리지 않았다 */
        readonly introductions: ReadonlyArray<Introduction & { readonly instanceId: string }>;
        readonly missingApps: ReadonlyArray<MissingApp>;
        readonly unknownPlaceholders: ReadonlyArray<Placeholder>;
    }
    | { readonly kind: "unknown_template" }
    | { readonly kind: "not_member" }
    | { readonly kind: "invalid"; readonly issues: ReadonlyArray<TemplateIssue> };

/** 넣는 조직에 설치한 앱과 그 앱이 지금 가진 권한(9단계의 동의). 매니페스트가 청하기만 한 권한은 빠진 권한으로 알린다 */
const installedIn = async (target: KernelConfig): Promise<ReadonlyArray<InstalledApp>> =>
{
    const apps = await listApps(target);
    const granted = await grantedPermissionsOf(apps, target);

    return apps.map((app) => ({ appId: app.id, permissions: granted[app.id] ?? [] }));
};

/** 팀 공간이나 프로젝트 공간에 템플릿 파일 하나를 처음 버전으로 쓴다. 쓰지 못하면 던진다 */
const writeSkeleton = async (scope: SpaceScope, file: { readonly path: string; readonly content: string }, by: string, config: KernelConfig, now: Date): Promise<string> =>
{
    const written = await writeDriveFile(scope, { path: file.path, content: file.content, baseVersion: 0 }, { type: "user_actor", userId: by }, config, now);

    if (written?.kind !== "written")
    {
        throw new Error(`템플릿 파일을 쓰지 못했어요: ${file.path} (${written?.kind ?? "없는 공간"})`);
    }

    return file.path;
};

/**
 * 넣는 조직의 설정. 호출한 조직이면 그대로이고, 다른 조직이면 호출한 사람이 그 조직의 구성원일 때만 그 조직의 역할로 세운다.
 * 사람이 아니거나 구성원이 아니면 `undefined` 다.
 */
const targetOf = async (tenantId: string, config: KernelConfig): Promise<KernelConfig | undefined> =>
{
    if (tenantId === config.tenantId)
    {
        return config;
    }

    const person = personOf(config);
    const membership = person === undefined ? undefined : (await config.store.listMemberships(person.userId)).find((found) => found.tenantId === tenantId);

    return person === undefined || membership === undefined
        ? undefined
        : kernelFor(tenantId, { kind: "person", userId: person.userId, role: membership.role, name: membership.name ?? person.name }, config);
};

type Planned = { readonly kind: "planned"; readonly target: KernelConfig; readonly plan: InjectionPlan } | { readonly kind: "unknown_template" } | { readonly kind: "not_member" };

/** 넣는 조직의 사람과 설치한 앱으로 도메인의 계획을 세운다 */
const planFor = async (request: InjectionRequest, config: KernelConfig): Promise<Planned> =>
{
    const source = await config.store.getTemplateVersion(config.tenantId, request.templateId, request.version);

    if (source === undefined)
    {
        return { kind: "unknown_template" };
    }

    const target = await targetOf(request.tenantId, config);

    if (target === undefined)
    {
        return { kind: "not_member" };
    }

    const plan = planInjection(source.content, {
        values: request.values,
        approvers: request.approvers,
        by: personOf(config)?.userId ?? request.by,
        people: await target.store.listMembers(target.tenantId),
        installedApps: await installedIn(target),
        ...(request.teamName === undefined ? {} : { teamName: request.teamName }),
    });

    return { kind: "planned", target, plan };
};

export type InjectionPreview = InjectionPlan | { readonly kind: "unknown_template" } | { readonly kind: "not_member" };

/**
 * 넣기 전에 계획만 세운다. 넣으면 생길 팀 · 팀원 · 일정 · 템플릿 파일 · 승인자 · 소개와 빠진 앱을, 서지 않으면 고칠 곳을 모두 돌려준다.
 * 아무것도 만들지 않는다. 넣기 화면의 마지막 걸음이 이것을 보인다.
 */
export const previewInjection = async (request: InjectionRequest, config: KernelConfig): Promise<InjectionPreview> =>
{
    const planned = await planFor(request, config);

    return planned.kind === "planned" ? planned.plan : planned;
};

/**
 * 템플릿의 한 버전을 조직에 넣는다. 팀 · 팀원마다 정의와 그 1 버전을 고정한 배포 · 팀장 · 일정 · 팀 공간의 프레임 · 승인자를 만들고,
 * 팀이 실행되는 템플릿을 적는다. 빠진 앱은 막지 않고 알린다.
 */
export const injectTemplate = async (request: InjectionRequest, config: KernelConfig, now: Date = new Date()): Promise<Injection> =>
{
    const planned = await planFor(request, config);

    if (planned.kind !== "planned")
    {
        return planned;
    }

    const { target, plan } = planned;

    if (plan.kind === "invalid")
    {
        return plan;
    }

    // ⚠ 넣는 사람은 팀원으로 세우지 않는다. 팀의 사람은 계획의 승인자다
    const team = await createTeam(plan.team.name, target, now, { joinCreator: false, purpose: plan.team.purpose });

    if (team === undefined)
    {
        throw new Error("팀을 만들지 못했어요");
    }

    const members: Array<TeamTemplate["members"][number]> = [];

    for (const member of plan.members)
    {
        const agent = await createAgent(member.definition, target, now);
        const deployment = await hire(agent.id, { ...member.deployment, agentVersion: agent.version }, target, now);

        if (deployment === undefined)
        {
            throw new Error(`배포를 만들지 못했어요: ${member.key}`);
        }

        await addTeamMember(team.id, { type: "instance", instanceId: deployment.id }, target, now);
        members.push({ key: member.key, agentId: agent.id, instanceId: deployment.id });
    }

    for (const userId of new Set(plan.approvers.map((approver) => approver.userId)))
    {
        await addTeamMember(team.id, { type: "user", userId }, target, now);
    }

    const lead = members.find((member) => member.key === plan.lead);

    if (lead !== undefined)
    {
        await setTeamLead(team.id, lead.instanceId, target);
    }

    const files: Array<string> = [];

    for (const file of plan.spaceFiles)
    {
        files.push(await writeSkeleton({ kind: "team", teamId: team.id }, file, request.by, target, now));
    }

    const link = await target.store.setTeamTemplate(target.tenantId, {
        teamId: team.id,
        source: { tenantId: config.tenantId, templateId: request.templateId, version: request.version },
        values: plan.values,
        approvers: plan.approvers.map(({ slot, userId }) => ({ slot, userId })),
        members,
        content: plan.content,
        injectedAt: now.toISOString(),
    });
    const settled = await target.store.getTeam(target.tenantId, team.id);

    if (link === undefined || settled === undefined)
    {
        throw new Error("팀이 실행되는 템플릿을 적지 못했어요");
    }

    const introductions = plan.introductions.flatMap((row) =>
    {
        const member = members.find((planned) => planned.key === row.key);

        return member === undefined ? [] : [{ ...row, instanceId: member.instanceId }];
    });

    return { kind: "injected", team: settled, link, files, introductions, missingApps: plan.missingApps, unknownPlaceholders: plan.unknownPlaceholders };
};

/** 프로젝트 템플릿의 일정. 팀원의 배포를 가리킨다 */
export interface ProjectSchedule
{
    readonly instanceId: string;
    readonly expression: string;
    readonly timezone: string;
    readonly message: string;
}

export type OpenedFromTemplate =
    | {
        readonly kind: "opened";
        readonly project: Project;
        /** 프로젝트 공간에 쓴 템플릿 파일의 경로. 폴더는 `<폴더>/.keep` 이다 */
        readonly files: ReadonlyArray<string>;
        /** 첫 메시지를 남긴 프로젝트 채널의 메시지(스레드의 뿌리). 프로젝트 템플릿에 첫 메시지가 없으면 없다 */
        readonly threadId?: string;
        /**
         * 프로젝트 템플릿의 일정. ⚠ 아직 걸지 않는다. 배포 하나가 일정 하나를 들고 그 자리는 팀 일정이 쓰므로, 프로젝트의 일정을 둘
         * 자리가 DB 에 생길 때까지 무엇을 걸어야 하는지만 돌려준다.
         */
        readonly schedules: ReadonlyArray<ProjectSchedule>;
    }
    | { readonly kind: "unknown_team" }
    | { readonly kind: "no_template" }
    /** 그 팀에 팀장이 없다. 프로젝트의 코디네이터를 맡을 에이전트가 없어 열지 않는다 */
    | { readonly kind: "no_lead" }
    | { readonly kind: "denied" }
    /** 그 팀의 팀장이 다른 사람이 만든 프로젝트를 이미 맡았다. 배포 하나는 한 사람의 프로젝트들만 맡는다(`openProject`, 2026-11-18) */
    | { readonly kind: "coordinator_taken" };

/**
 * 그 사람이 팀의 템플릿으로 프로젝트를 열 수 있는가. 그 팀의 공간에 쓸 수 있는 사람(팀원 · 조직의 소유자)이고, 그 프로젝트를 만들 사람이어야 한다.
 *
 * ⚠ 2026-11-18 전에는 서기 전의 프로젝트 공간에 쓸 수 있는지로 물었다. 이제 프로젝트 공간에는 만든 사람만 쓰므로(`canWrite`) 그 물음은 늘 참이라,
 *    템플릿을 가진 팀의 공간으로 묻는다.
 */
const canOpenFrom = async (team: Team, by: string, config: KernelConfig): Promise<boolean> =>
{
    const [members, instances, teams] = await Promise.all([config.store.listMembers(config.tenantId), config.store.listInstances(config.tenantId), config.store.listTeams(config.tenantId)]);
    const roster: Roster = { members, instanceIds: instances.map((instance) => instance.id), teams, projects: [] };

    return personOf(config)?.userId === by && canWrite(roster, { type: "user", userId: by }, { kind: "team", teamId: team.id });
};

/**
 * 팀이 실행되는 템플릿의 프로젝트 템플릿으로 새 프로젝트를 연다. 그 팀이 연 팀이 되고, 코디네이터는 그 팀의 팀장이며, 목적은 넣을 때 채운
 * 프로젝트 템플릿의 목적이다(없으면 빈 글). 프로젝트 공간에
 * 폴더와 템플릿 파일을 쓰고, 첫 메시지가 있으면 프로젝트 채널 본문에 남겨 코디네이터의 채널 세션에 보낸다(`tellCoordinator`). `threadId` 는 그 메시지의 번호다.
 *
 * ⚠ 여는 사람(`by`)은 호출한 사람이고 그 팀의 공간에 쓸 수 있어야 한다(팀원 · 조직의 소유자). 아니면 열지 않는다(`denied`). 여는 사람이 프로젝트를
 *    만든 사람이 되어 템플릿 파일을 쓴다. 프로젝트 공간에는 만든 사람만 쓴다(2026-11-18).
 * ⚠ 팀장이 없는 팀은 열지 않는다(`no_lead`). 프로젝트는 늘 코디네이터 에이전트를 둔다.
 */
export const openProjectFromTemplate = async (teamId: string, name: string, by: string, config: KernelConfig, now: Date = new Date()): Promise<OpenedFromTemplate> =>
{
    const team = await config.store.getTeam(config.tenantId, teamId);

    if (team === undefined)
    {
        return { kind: "unknown_team" };
    }

    const link = await config.store.getTeamTemplate(config.tenantId, teamId);

    if (link === undefined)
    {
        return { kind: "no_template" };
    }

    if (team.leadInstanceId === undefined)
    {
        return { kind: "no_lead" };
    }

    if (!await canOpenFrom(team, by, config))
    {
        return { kind: "denied" };
    }

    const opened = await openProject({ name, teamIds: [], originTeamId: teamId, ...(link.content.project.purpose === undefined ? {} : { purpose: link.content.project.purpose }) }, config, now);

    if (opened.kind !== "opened")
    {
        return opened.kind === "coordinator_taken" ? opened : { kind: "unknown_team" };
    }

    const template = link.content.project;
    const scope: SpaceScope = { kind: "project", projectId: opened.project.id };
    const files: Array<string> = [];

    for (const file of [...template.folders.map((folder) => ({ path: `${folder}/.keep`, content: "" })), ...template.files])
    {
        files.push(await writeSkeleton(scope, file, by, config, now));
    }

    const threadId = template.firstMessage === undefined ? undefined : await tellCoordinator(opened.project.id, { text: template.firstMessage }, config, now);
    const project = await config.store.getProject(config.tenantId, opened.project.id) ?? opened.project;
    const schedules = template.schedules.flatMap((schedule): ReadonlyArray<ProjectSchedule> =>
    {
        const member = link.members.find((row) => row.key === schedule.member);

        return member === undefined ? [] : [{ instanceId: member.instanceId, expression: schedule.expression, timezone: schedule.timezone, message: schedule.message }];
    });

    return { kind: "opened", project, files, ...(threadId === undefined ? {} : { threadId }), schedules };
};
