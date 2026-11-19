import { appsToLoad } from "./definition-parts";
import type { AgentConfig } from "./definition";
import { appToolChoiceOf, builtinChoiceOf, type DeploymentToolPermissions } from "./deployment-tools";
import { agentToolset, BUILTIN_TOOLS, toolEnabled, type ToolChoice } from "./toolsets";

/**
 * 에이전트 정의를 Managed Agents 의 요청 본문으로 펼친다(2026-11-18, `docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md`).
 * 구성 › 원본이 이 결과를 보인다.
 *
 * ⚠ **`mcp_servers` · `mcp_toolset` · `skills` · `permission_policy` 는 저장하지 않고 보일 때 · 실행할 때 펼친다.** 에이전트 정의는 앱 번호만 적고, 앱이 서버와 스킬을 든다.
 *    앱 하나가 MCP 서버 하나(이름은 앱 번호)와 그 도구 묶음 하나, 그 앱에 든 스킬마다 `custom` 스킬 하나(`<앱 번호>:<스킬 이름>`)가 된다.
 * ⚠ 펼치는 앱은 세션이 싣는 앱과 같다(`appsToLoad`: 에이전트 정의의 앱 가운데 설치한 것, 앱 칸이 없는 옛 에이전트 정의는 설치한 앱 모두).
 * ⚠ 권한은 고용한 에이전트의 것이라 에이전트 정의만으로는 펼치지 않는다. 고용한 에이전트의 도구 권한을 주면 도구마다 `permission_policy` 로, 끄기는 `enabled: false` 로 펼친다.
 * ⚠ 펼친 본문을 다시 에이전트 정의로 읽으면 펼친 칸은 버려진다(`decodeAgentConfig`). 원본에서 고쳐도 남는 것은 에이전트 정의의 칸뿐이다.
 */
export interface BodyApp
{
    readonly appId: string;
    readonly url: string;
    /** 그 앱에 든 스킬의 이름 */
    readonly skills: ReadonlyArray<string>;
    /** 그 앱이 모델에 내놓는 도구의 이름. 고용한 에이전트의 도구마다의 권한을 펼칠 때 쓴다 */
    readonly tools?: ReadonlyArray<string>;
}

type Policy = { readonly type: "always_allow" | "always_ask" | "auto" };

interface ToolLine
{
    readonly name: string;
    readonly enabled?: boolean;
    readonly permission_policy?: Policy;
    readonly allowed_domains?: ReadonlyArray<string>;
}

export interface ManagedAgentsBody extends Omit<AgentConfig, "tools">
{
    readonly tools: ReadonlyArray<
        | { readonly type: AgentConfig["tools"][number]["type"]; readonly default_config?: { readonly enabled?: boolean }; readonly configs?: ReadonlyArray<ToolLine> }
        | { readonly type: "mcp_toolset"; readonly mcp_server_name: string; readonly default_config?: { readonly enabled: boolean; readonly permission_policy?: Policy }; readonly configs?: ReadonlyArray<ToolLine> }
    >;
    readonly mcp_servers: ReadonlyArray<{ readonly type: "url"; readonly name: string; readonly url: string }>;
    readonly skills: ReadonlyArray<{ readonly type: "custom"; readonly skill_id: string }>;
}

const asLine = (name: string, choice: ToolChoice): ToolLine =>
    choice === "off" ? { name, enabled: false } : { name, enabled: true, permission_policy: { type: choice } };

export const expandedBody = (config: AgentConfig, installed: ReadonlyArray<BodyApp>, permissions?: DeploymentToolPermissions): ManagedAgentsBody =>
{
    const { ids } = appsToLoad(config, installed.map((app) => app.appId));
    const apps = ids.flatMap((id) => installed.filter((app) => app.appId === id));
    const toolset = agentToolset(config);
    const builtin = toolset === undefined
        ? []
        : [permissions === undefined
            ? toolset
            : {
                ...toolset,
                configs: BUILTIN_TOOLS.map((tool) =>
                {
                    const domains = toolset.configs?.find((line) => line.name === tool.name)?.allowed_domains;

                    return { ...asLine(tool.name, toolEnabled(config, tool.name) ? builtinChoiceOf(permissions, tool.name) : "off"), ...(domains === undefined ? {} : { allowed_domains: domains }) };
                }),
            }];

    return {
        ...config,
        tools: [
            ...builtin,
            ...apps.map((app) => (permissions === undefined
                ? { type: "mcp_toolset" as const, mcp_server_name: app.appId }
                : {
                    type: "mcp_toolset" as const,
                    mcp_server_name: app.appId,
                    configs: (app.tools ?? []).map((tool) => asLine(tool, appToolChoiceOf(permissions, app.appId, tool))),
                })),
        ],
        mcp_servers: apps.map((app) => ({ type: "url" as const, name: app.appId, url: app.url })),
        skills: apps.flatMap((app) => app.skills.map((skill) => ({ type: "custom" as const, skill_id: `${app.appId}:${skill}` }))),
    };
};
