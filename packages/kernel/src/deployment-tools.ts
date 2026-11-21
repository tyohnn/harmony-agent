import { appsToLoad, BUILTIN_TOOLS, toolEnabled, toolPermissionsIssue, type AgentConfig, type AgentInstance, type DeploymentToolPermissions } from "@os-playground/agents";
import { modelVisible, toolKind, type AppLogo, type AppManifest } from "@os-playground/apps";

import { appLogos } from "./app-logos";
import { appSkills } from "./app-skills";
import { appToolList, listApps } from "./apps";
import type { KernelConfig } from "./config";
import { isManagedDeployment } from "./managed";
import { ownsDeployment } from "./project-control";
import { toolPermissionsOfTenant, type ToolPolicies } from "./tool-permissions";

/**
 * 앱 카드가 보일 것과 고용한 에이전트의 「도구 권한」 탭(2026-11-18, `docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md`).
 *
 * ⚠ **앱 카드는 이름 · 아이콘 · 그 앱이 내놓는 도구와 스킬의 이름만 보인다.** 도구는 앱 서버의 목록을 호출한 사람의 연결로 읽고(`appToolList`, 스토어의 목록이 보류한 도구와 화면만 호출하는 도구는 뺀다),
 *    닿지 않거나 연결하지 않아 읽지 못하면 비우고 `toolsRead: false` 로 알린다. 스킬은 설치한 버전의 묶음에서 읽는다(`appSkills`).
 * ⚠ **「도구 권한」 탭은 기본 제공 도구 여섯과 그 고용한 에이전트의 에이전트 정의(고정한 버전, 없으면 최신)에 적힌 앱 가운데 설치한 것마다 한 장이다.**
 *    앱마다 조직의 정책(상한)을 함께 실어 화면이 넘지 못하는 값을 막는다. 앱 칸이 없는 옛 에이전트 정의는 설치한 앱 모두다(`appsToLoad`).
 * ⚠ **바꾸는 사람은 고용한 에이전트를 고칠 수 있는 사람이다**(환경 바꾸기 `setDeploymentEnvironment` 와 같은 판정): 그 조직의 사람이고, 하모니는 읽기와 바꾸기 모두 `managed`,
 *    보관한 고용한 에이전트는 `archived` 로 거절한다. 모양 · 상한은 도메인의 `toolPermissionsIssue` 가 잰다(`invalid`).
 * ⚠ 실행 주체마다 사람이 추가한 앱(`os.person_app`)으로 거르는 일은 `person-apps` 브랜치의 몫이다. 여기서는 조직이 설치한 앱 그대로다.
 */
export interface CatalogTool
{
    readonly name: string;
    /** 앱이 읽기만 한다고 적은 도구인가(`readOnlyHint`). 조직의 도구 권한 화면과 같은 가르기다 */
    readonly readOnly: boolean;
}

export interface AppCatalogRow
{
    readonly appId: string;
    readonly name: string;
    readonly logo?: AppLogo;
    readonly tools: ReadonlyArray<CatalogTool>;
    /** 앱 서버의 도구 목록을 읽었는가. 닿지 않거나 연결하지 않았으면 `false` 이고 `tools` 가 비어 있다 */
    readonly toolsRead: boolean;
    readonly skills: ReadonlyArray<string>;
    /** 앱 서버의 주소. 원본 보기가 Managed Agents 의 `mcp_servers` 로 펼친다 */
    readonly url: string;
}

const catalogRow = async (app: AppManifest, logo: AppLogo | undefined, skills: ReadonlyArray<string>, config: KernelConfig): Promise<AppCatalogRow> =>
{
    const listed = await appToolList(app, config).catch(() => undefined);
    const tools = listed?.ok === true ? listed.value.filter((tool) => modelVisible(tool.meta)).map((tool) => ({ name: tool.name, readOnly: toolKind(tool) === "read" })) : [];

    return { appId: app.id, name: app.name, ...(logo === undefined ? {} : { logo }), tools, toolsRead: listed?.ok === true, skills, url: app.server.url };
};

/** 조직이 설치한 앱마다 카드의 값. `only` 를 주면 그 번호의 앱만 앱 서버를 부른다 */
export const appCatalog = async (config: KernelConfig, only?: ReadonlyArray<string>): Promise<ReadonlyArray<AppCatalogRow>> =>
{
    const [apps, logos, skills] = await Promise.all([listApps(config), appLogos(config), appSkills(config)]);
    const picked = only === undefined ? apps : apps.filter((app) => only.includes(app.id));

    return Promise.all(picked.map((app) => catalogRow(app, logos[app.id], (skills[app.id] ?? []).map((skill) => skill.name), config)));
};

/** 고용한 에이전트가 쓰는 에이전트 정의. 고정한 버전이 있으면 그 버전, 없으면 최신이다 */
const definitionOf = async (deployment: AgentInstance, config: KernelConfig): Promise<AgentConfig | undefined> =>
{
    if (deployment.agentVersion !== undefined)
    {
        return (await config.store.getAgentVersion(config.tenantId, deployment.agentId, deployment.agentVersion))?.config;
    }

    return (await config.store.getAgent(config.tenantId, deployment.agentId))?.config;
};

export interface DeploymentToolsView
{
    readonly permissions: DeploymentToolPermissions;
    /** 호출한 사람이 바꿀 수 있는가. 보관한 고용한 에이전트는 아니다 */
    readonly editable: boolean;
    /** 기본 제공 도구 여섯. 에이전트 정의가 끈 도구는 `enabled: false` 이고 권한을 받지 않는다 */
    readonly builtin: ReadonlyArray<{ readonly name: string; readonly label: string; readonly enabled: boolean }>;
    /** 에이전트 정의에 적힌 설치한 앱마다 카드의 값과 조직의 정책(상한) */
    readonly apps: ReadonlyArray<AppCatalogRow & { readonly policies: ToolPolicies }>;
    /** 에이전트 정의에 적혔지만 조직이 설치하지 않은 앱 */
    readonly missing: ReadonlyArray<string>;
}

/**
 * 고용한 에이전트의 「도구 권한」 탭. 없거나 남이 고용한(2026-11-20) 고용한 에이전트 · 에이전트 정의를 잃은 고용한 에이전트면 `undefined` 다.
 *
 * ⚠ 하모니는 `managed` 다(2026-11-19). 하모니는 고용한 에이전트로 보이지 않고 도구 권한도 갖지 않는다. 하모니의 턴은 조직의 상한만 싣는다.
 */
export const deploymentToolsView = async (id: string, config: KernelConfig): Promise<DeploymentToolsView | "managed" | undefined> =>
{
    const deployment = await config.store.getAgentInstance(config.tenantId, id);
    const definition = deployment === undefined ? undefined : await definitionOf(deployment, config);

    if (deployment === undefined || definition === undefined)
    {
        return undefined;
    }

    if (await isManagedDeployment(id, config))
    {
        return "managed";
    }

    // ⚠ 남이 고용한 에이전트는 없는 것이다(`ownsDeployment`, 2026-11-20)
    if (!await ownsDeployment(id, config))
    {
        return undefined;
    }

    const installed = await listApps(config);
    const listed = appsToLoad(definition, installed.map((app) => app.id));
    const [apps, policies] = await Promise.all([appCatalog(config, listed.ids), toolPermissionsOfTenant(config)]);

    return {
        permissions: deployment.toolPermissions ?? {},
        editable: deployment.status !== "archived",
        builtin: BUILTIN_TOOLS.map((tool) => ({ name: tool.name, label: tool.label, enabled: toolEnabled(definition, tool.name) })),
        apps: listed.ids.flatMap((appId) => apps.filter((app) => app.appId === appId).map((app) => ({ ...app, policies: policies[appId] ?? {} }))),
        missing: listed.dropped.map((dropped) => dropped.appId),
    };
};

export type DeploymentToolsResult = AgentInstance | "archived" | "managed" | "invalid" | undefined;

/** 고용한 에이전트의 도구 권한을 통째로 바꾼다. 다음 턴부터 걸린다(`turn-real.ts` 가 턴마다 다시 읽는다) */
export const setDeploymentToolPermissions = async (id: string, permissions: DeploymentToolPermissions, config: KernelConfig, now: Date = new Date()): Promise<DeploymentToolsResult> =>
{
    if (toolPermissionsIssue(permissions) !== undefined)
    {
        return "invalid";
    }

    if ((await config.store.getAgentInstance(config.tenantId, id)) === undefined)
    {
        return undefined;
    }

    if (await isManagedDeployment(id, config))
    {
        return "managed";
    }

    if (!await ownsDeployment(id, config))
    {
        return undefined;
    }

    return config.store.updateAgentInstance(config.tenantId, id, { toolPermissions: permissions }, now.toISOString());
};
