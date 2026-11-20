import { randomUUID } from "node:crypto";

import { diffTemplates, validateTemplate, type AgentInstance, type TeamTemplate, type Template, type TemplateDiff, type TemplateIssue, type TemplateMember, type TemplateRecord, type TemplateSchedule, type TemplateVersion } from "@os-playground/agents";

import { visibleChannel } from "./access";
import { purposeOf } from "./channel-purpose";
import { type KernelConfig } from "./config";
import { readSpaceFile, textOf } from "./drive-bytes";

/**
 * 팀 템플릿(11단계). 팀을 뽑아 초안을 만들고(`exportTeam`), 버전으로 저장하고(`saveTemplate`), 두 버전을 견준다.
 * 다른 조직에 넣는 일과 템플릿으로 프로젝트를 여는 일은 `template-inject.ts` 가 한다.
 *
 * ⚠ **뽑은 초안에는 일하는 방식만 담는다.** 팀원의 에이전트 정의(고용한 에이전트가 고정한 버전, 고정하지 않았으면 지금 버전) · 팀장 · 고용한 에이전트의 일정과 첫 메시지 ·
 *    지금 팀 공간의 파일 · 팀의 목적이다. 목적이 빈 팀의 초안에는 목적 칸을 두지 않는다. 기억 · 프로젝트 공간의 파일 · 대화는 담지 않는다.
 * ⚠ 초안의 채울 칸 · 승인 자리 · 필요한 앱 · 프로젝트 템플릿은 비어 있다. 만든 사람이 채운 뒤 저장한다. 템플릿을 넣어 만든 팀이면
 *    그 팀이 실행되는 템플릿의 앱 · 승인 자리 · 프로젝트 템플릿을 그대로 담는다. 값은 이미 채워져 있으므로 채울 칸은 담지 않는다.
 * ⚠ 팀원의 키는 고용한 에이전트의 이름이다. 이름이 겹치면 뒤에 번호를 붙인다. 템플릿을 넣어 만든 팀이면 넣을 때의 키를 그대로 쓴다.
 * ⚠ 누가 뽑고 저장할 수 있는지는 아직 판정하지 않는다. 팀의 관리 동작과 같이 창의 사람이 호출한다.
 */
export type { TeamTemplate, Template, TemplateDiff, TemplateIssue, TemplateRecord, TemplateVersion } from "@os-playground/agents";

export const listTemplates = async (config: KernelConfig): Promise<ReadonlyArray<TemplateRecord>> => config.store.listTemplates(config.tenantId);

export const getTemplate = async (id: string, config: KernelConfig): Promise<TemplateRecord | undefined> => config.store.getTemplate(config.tenantId, id);

export const templateVersions = async (id: string, config: KernelConfig): Promise<ReadonlyArray<TemplateVersion>> => config.store.listTemplateVersions(config.tenantId, id);

/** 팀이 실행되는 템플릿. 템플릿 없이 만든 팀은 `undefined` 다 */
export const teamTemplate = async (teamId: string, config: KernelConfig): Promise<TeamTemplate | undefined> => config.store.getTeamTemplate(config.tenantId, teamId);

export type SavedTemplate =
    | { readonly kind: "saved"; readonly template: TemplateRecord }
    | { readonly kind: "invalid"; readonly issues: ReadonlyArray<TemplateIssue> }
    | { readonly kind: "conflict"; readonly current: number }
    | { readonly kind: "unknown_template" };

/**
 * 템플릿을 저장한다. 번호를 주지 않으면 새 템플릿(버전 1)이고, 주면 그 템플릿의 새 버전이다. 검사를 지나지 못하면 저장하지 않는다.
 * 바뀐 것이 없으면 지금 버전을 그대로 돌려주고, 기준 버전(`expectedVersion`)이 지금과 다르면 `conflict` 다.
 */
export const saveTemplate = async (draft: Template, options: { readonly templateId?: string; readonly expectedVersion?: number } = {}, config: KernelConfig, now: Date = new Date()): Promise<SavedTemplate> =>
{
    const issues = validateTemplate(draft);

    if (issues.length > 0)
    {
        return { kind: "invalid", issues };
    }

    if (options.templateId === undefined)
    {
        return { kind: "saved", template: await config.store.createTemplate(config.tenantId, { id: randomUUID(), content: draft, now: now.toISOString() }) };
    }

    const updated = await config.store.updateTemplate(config.tenantId, options.templateId, draft, now.toISOString(), options.expectedVersion);

    if (updated === undefined)
    {
        return { kind: "unknown_template" };
    }

    if (updated === "conflict")
    {
        const current = await config.store.getTemplate(config.tenantId, options.templateId);

        return { kind: "conflict", current: current?.version ?? 0 };
    }

    return { kind: "saved", template: updated };
};

/** 두 버전의 차이. 올리기 화면의 재료다. 없는 템플릿이나 버전이면 `undefined` 다 */
export const compareTemplateVersions = async (id: string, before: number, after: number, config: KernelConfig): Promise<TemplateDiff | undefined> =>
{
    const [earlier, later] = await Promise.all([config.store.getTemplateVersion(config.tenantId, id, before), config.store.getTemplateVersion(config.tenantId, id, after)]);

    return earlier === undefined || later === undefined ? undefined : diffTemplates(earlier.content, later.content);
};

/** 고용한 에이전트마다 겹치지 않는 키. 넣을 때의 키가 있으면 그것을, 없으면 고용한 에이전트의 이름을 쓴다 */
const keysOf = (deployments: ReadonlyArray<AgentInstance>, link: TeamTemplate | undefined): ReadonlyMap<string, string> =>
{
    const taken = new Set<string>();
    const keys = new Map<string, string>();

    for (const deployment of deployments)
    {
        const wanted = link?.members.find((member) => member.instanceId === deployment.id)?.key ?? deployment.name;
        let key = wanted;

        for (let suffix = 2; taken.has(key); suffix += 1)
        {
            key = `${wanted} ${suffix}`;
        }

        taken.add(key);
        keys.set(deployment.id, key);
    }

    return keys;
};

/** 팀 공간의 지금 글 파일. 경로 차례다. 템플릿의 프레임은 글이라 그림 · PDF 같은 글이 아닌 파일은 담지 않는다 */
const spaceFiles = async (teamId: string, config: KernelConfig): Promise<Template["space"]> =>
{
    const space = await config.store.getSpace(config.tenantId, { kind: "team", teamId });
    const entries = space === undefined ? [] : await config.store.listDriveFiles(config.tenantId, space.id);
    const files = await Promise.all(entries.map((entry) => readSpaceFile(entry.spaceId, entry.path, config)));

    return files.flatMap((file) =>
    {
        const content = file === undefined ? null : textOf(file);

        return file === undefined || content === null ? [] : [{ path: file.entry.path, content }];
    });
};

/**
 * 팀을 뽑아 템플릿 초안을 만든다. 없는 팀이거나 호출하는 쪽이 볼 수 없는 팀(비공개 팀의 바깥 사람)이면 `undefined` 다.
 *
 * ⚠ 초안에는 팀 공간(드라이브)의 글 파일이 실린다. 팀 채널을 볼 수 없는 사람이 뽑으면 그 파일이 새 템플릿으로 새어 나간다.
 *
 * ⚠ 보관한 고용한 에이전트는 담지 않는다. 더 일하지 않는 팀원이다.
 */
export const exportTeam = async (teamId: string, config: KernelConfig): Promise<Template | undefined> =>
{
    const team = await config.store.getTeam(config.tenantId, teamId);

    if (team === undefined || !await visibleChannel({ kind: "team", teamId }, config))
    {
        return undefined;
    }

    const link = await config.store.getTeamTemplate(config.tenantId, teamId);
    const found = await Promise.all(team.members.flatMap((member) => (member.type === "instance" ? [config.store.getAgentInstance(config.tenantId, member.instanceId)] : [])));
    const deployments = found.flatMap((deployment) => (deployment === undefined || deployment.status === "archived" ? [] : [deployment]));
    const keys = keysOf(deployments, link);
    const pinned = await Promise.all(deployments.map(async (deployment) =>
    {
        const agent = await config.store.getAgent(config.tenantId, deployment.agentId);
        const version = agent === undefined ? undefined : await config.store.getAgentVersion(config.tenantId, agent.id, deployment.agentVersion ?? agent.version);

        return version === undefined ? [] : [{ deployment, version }];
    }));

    const members: Array<TemplateMember> = [];
    // ⚠ 고용한 에이전트는 더 일정을 들지 않는다(2026-11-18, 일정은 프로젝트의 트리거). 팀 일정은 그 팀이 실행되는 템플릿에 적힌 것을 그대로 옮긴다
    const keyed = new Set(pinned.flat().map(({ deployment }) => keys.get(deployment.id) ?? deployment.name));
    const schedules: ReadonlyArray<TemplateSchedule> = (link?.content.schedules ?? []).filter((schedule) => keyed.has(schedule.member));
    const scheduled = new Set(schedules.map((schedule) => schedule.member));

    for (const { deployment, version } of pinned.flat())
    {
        const key = keys.get(deployment.id) ?? deployment.name;

        members.push({
            key,
            role: deployment.name,
            agent: version.config,
            definitionVersion: version.version,
            ...(!scheduled.has(key) && deployment.initialMessage !== undefined ? { initialMessage: deployment.initialMessage } : {}),
            ...(deployment.budgetUsd === undefined ? {} : { budgetUsd: deployment.budgetUsd }),
        });
    }

    const lead = team.leadInstanceId === undefined ? undefined : keys.get(team.leadInstanceId);
    // ⚠ 목적을 적은 적 없는 지난 팀이면 `purposeOf` 가 지난 캔버스에서 한 번 옮겨 적는다
    const purpose = await purposeOf({ kind: "team", teamId }, config) ?? "";

    return {
        name: team.name,
        ...(link?.content.description === undefined ? {} : { description: link.content.description }),
        ...(purpose === "" ? {} : { purpose }),
        members,
        ...(lead === undefined ? {} : { lead }),
        apps: link?.content.apps ?? [],
        schedules,
        approvals: link?.content.approvals ?? [],
        space: await spaceFiles(teamId, config),
        project: link?.content.project ?? { folders: [], files: [], schedules: [] },
        variables: [],
    };
};
