import { AGENT_TOOLSET, blankConfig, type AgentConfig, type AgentToolset, type CustomTool, type McpToolset, type PermissionPolicy } from "./definition";

/**
 * 도구 권한을 읽고 바꾸는 순수 함수. Console 의 도구 권한 줄(⚡ 자동 · ✓ 늘 허용 · ✋ 늘 묻기 · ⊗ 끄기)이 이것을 부른다.
 *
 * ⚠ 한 도구의 권한은 `configs` 의 그 도구 → `default_config` → Managed Agents 의 기본값 차례로 정한다. 기본값은 기본 제공
 *    도구가 늘 허용, MCP 도구가 늘 묻기다(Managed Agents 와 같다). `enabled: false` 면 정책과 상관없이 끈 것이다.
 * ⚠ 권한을 바꾸면 그 도구의 `configs` 줄만 고친다. 모두 바꾸기는 `default_config` 를 바꾸고 도구마다의 줄을 지운다.
 */
export type ToolChoice = "auto" | "always_allow" | "always_ask" | "off";

export const TOOL_CHOICES: ReadonlyArray<{ readonly key: ToolChoice; readonly label: string }> = [
    { key: "auto", label: "자동" },
    { key: "always_allow", label: "늘 허용" },
    { key: "always_ask", label: "늘 묻기" },
    { key: "off", label: "끄기" },
];

/**
 * 기본 제공 도구 여섯. 이름은 Managed Agents 의 것이고, `sdk` 는 같은 일을 하는 클로드 코드의 도구다.
 *
 * ⚠ **Managed Agents 의 `glob` · `grep` 은 두지 않는다(사람의 결정, 2026-11-06).** 클로드 코드 2.1.318 은 `Glob` · `Grep` 을 등록하지
 *    않아 `init` 의 도구 목록에 없고(녹취 `20261106-015200`), 검색은 `Bash` 로 한다. 켜도 꺼도 아무 일을 하지 않는 줄이라 걷었다.
 *    정의에 두 줄(`configs`)이 남아 있어도 읽기는 그대로 받고, 세션에는 아무것도 싣지 않는다.
 */
export const BUILTIN_TOOLS = [
    { name: "bash", label: "bash 명령 실행", sdk: "Bash" },
    { name: "read", label: "파일 읽기", sdk: "Read" },
    { name: "write", label: "파일 쓰기", sdk: "Write" },
    { name: "edit", label: "파일 내 문자열 교체", sdk: "Edit" },
    { name: "web_fetch", label: "URL 콘텐츠 가져오기", sdk: "WebFetch" },
    { name: "web_search", label: "웹 검색", sdk: "WebSearch" },
] as const;

type Toolset = AgentToolset | McpToolset;

type AnyTool = AgentConfig["tools"][number];

const choiceOf = (enabled: boolean | undefined, policy: PermissionPolicy | undefined, fallback: PermissionPolicy["type"]): ToolChoice =>
    enabled === false ? "off" : (policy?.type ?? fallback);

const toolChoiceIn = (toolset: Toolset, name: string, fallback: PermissionPolicy["type"]): ToolChoice =>
{
    const own = toolset.configs?.find((config) => config.name === name);
    const enabled = own?.enabled ?? toolset.default_config?.enabled;

    return choiceOf(enabled, own?.permission_policy ?? toolset.default_config?.permission_policy, fallback);
};

const asConfig = (choice: ToolChoice): { enabled: boolean; permission_policy?: PermissionPolicy } =>
    choice === "off" ? { enabled: false } : { enabled: true, permission_policy: { type: choice } };

const withConfig = <T extends Toolset>(toolset: T, name: string, choice: ToolChoice): T => ({
    ...toolset,
    configs: [...(toolset.configs ?? []).filter((config) => config.name !== name), { name, ...asConfig(choice) }],
});

export const agentToolset = (config: AgentConfig): AgentToolset | undefined =>
    config.tools.find((tool): tool is AgentToolset => tool.type === AGENT_TOOLSET);

export const mcpToolset = (config: AgentConfig, server: string): McpToolset | undefined =>
    config.tools.find((tool): tool is McpToolset => tool.type === "mcp_toolset" && tool.mcp_server_name === server);

/** 기본 제공 도구 하나의 권한. 기본 제공 도구 묶음을 뺐으면 모두 끈 것이다 */
export const toolChoice = (config: AgentConfig, name: string): ToolChoice =>
{
    const toolset = agentToolset(config);

    return toolset === undefined ? "off" : toolChoiceIn(toolset, name, "always_allow");
};

const replaceTool = (config: AgentConfig, match: (tool: AnyTool) => boolean, next: AnyTool): AgentConfig =>
    ({ ...config, tools: config.tools.some(match) ? config.tools.map((tool) => (match(tool) ? next : tool)) : [...config.tools, next] });

const isAgentToolset = (tool: AnyTool): boolean => tool.type === AGENT_TOOLSET;

export const withToolChoice = (config: AgentConfig, name: string, choice: ToolChoice): AgentConfig =>
    replaceTool(config, isAgentToolset, withConfig(agentToolset(config) ?? { type: AGENT_TOOLSET }, name, choice));

/** 기본 제공 도구를 모두 같은 권한으로. 도구마다의 줄을 지우고 기본값만 남긴다 */
export const withAllTools = (config: AgentConfig, choice: ToolChoice): AgentConfig =>
    replaceTool(config, isAgentToolset, { type: AGENT_TOOLSET, default_config: asConfig(choice) });

export const withoutAgentToolset = (config: AgentConfig): AgentConfig => ({ ...config, tools: config.tools.filter((tool) => !isAgentToolset(tool)) });

/** 기본 제공 도구 묶음을 다시 더한다. 빈 정의와 같은 시작점(웹 도구까지 모두 자동)이다 */
export const withAgentToolset = (config: AgentConfig): AgentConfig =>
    agentToolset(config) === undefined ? { ...config, tools: [...(blankConfig(config.name).tools), ...config.tools] } : config;

/** MCP 서버 하나의 도구 권한(서버 전체). 묶음이 없으면 끈 것이다 */
export const mcpChoice = (config: AgentConfig, server: string): ToolChoice =>
{
    const toolset = mcpToolset(config, server);

    return toolset === undefined ? "off" : choiceOf(toolset.default_config?.enabled, toolset.default_config?.permission_policy, "always_ask");
};

export const withMcpChoice = (config: AgentConfig, server: string, choice: ToolChoice): AgentConfig =>
{
    const isServer = (tool: AnyTool): boolean => tool.type === "mcp_toolset" && tool.mcp_server_name === server;
    const current = mcpToolset(config, server) ?? { type: "mcp_toolset", mcp_server_name: server };

    return replaceTool(config, isServer, { ...current, default_config: asConfig(choice) });
};

/** MCP 서버를 더한다. 같은 이름이 있으면 주소만 바꾼다. 도구 권한은 Managed Agents 의 기본값(늘 묻기)으로 시작한다 */
export const withMcpServer = (config: AgentConfig, server: { readonly name: string; readonly url: string }): AgentConfig =>
{
    const servers = [...config.mcp_servers.filter((other) => other.name !== server.name), { type: "url" as const, name: server.name, url: server.url }];

    return mcpToolset(config, server.name) === undefined
        ? { ...config, mcp_servers: servers, tools: [...config.tools, { type: "mcp_toolset", mcp_server_name: server.name }] }
        : { ...config, mcp_servers: servers };
};

export const withoutMcpServer = (config: AgentConfig, name: string): AgentConfig => ({
    ...config,
    mcp_servers: config.mcp_servers.filter((server) => server.name !== name),
    tools: config.tools.filter((tool) => tool.type !== "mcp_toolset" || tool.mcp_server_name !== name),
});

/**
 * 설명 한 단락으로 정의의 초안을 짓는다. Console 의 「무엇을 만들고 싶으신가요?」는 모델이 초안을 짓는데, 이 창은 실물 열쇠가
 * 생기기 전까지 설명을 이름 · 설명 · 시스템 프롬프트에 그대로 옮긴다.
 */
export const fromDescription = (text: string, model?: string): AgentConfig =>
{
    const trimmed = text.trim();
    const first = trimmed.split(/[\n.!?]/)[0]?.trim() ?? "";
    const name = first.length > 30 ? `${first.slice(0, 29)}…` : first;

    return { ...blankConfig(name === "" ? "새 에이전트" : name, model), description: trimmed, system: trimmed };
};

export const customTools = (config: AgentConfig): ReadonlyArray<CustomTool> => config.tools.filter((tool): tool is CustomTool => tool.type === "custom");

/** 커스텀 도구를 더한다. 같은 이름이 있으면 바꾼다 */
export const withCustomTool = (config: AgentConfig, tool: Omit<CustomTool, "type">): AgentConfig =>
    replaceTool(config, (other) => other.type === "custom" && other.name === tool.name, { type: "custom", ...tool });

export const withoutCustomTool = (config: AgentConfig, name: string): AgentConfig =>
    ({ ...config, tools: config.tools.filter((tool) => tool.type !== "custom" || tool.name !== name) });

/** 스킬을 더한다. 같은 스킬이 있으면 그대로 둔다 */
export const withSkill = (config: AgentConfig, skill: AgentConfig["skills"][number]): AgentConfig =>
    config.skills.some((other) => other.skill_id === skill.skill_id) ? config : { ...config, skills: [...config.skills, skill] };

export const withoutSkill = (config: AgentConfig, skillId: string): AgentConfig => ({ ...config, skills: config.skills.filter((skill) => skill.skill_id !== skillId) });

/**
 * 멀티에이전트의 세 칸. Console 의 체크박스(Workflows · Subagents · 어드바이저)와 같다.
 *
 * ⚠ 하나라도 켜면 `multiagent_20261001` 을 두고 세 칸을 모두 적는다. Managed Agents 는 적지 않은 칸을 기본값(워크플로 ·
 *    서브에이전트는 켬)으로 채우므로, 끈 것도 끔으로 적어야 Console 의 체크와 같아진다. 셋 다 끄면 칸을 지운다.
 * ⚠ 서브에이전트를 켜면 명단은 자기 자신 하나(`{type: "self"}`)로, 어드바이저는 가장 센 모델로 시작한다.
 */
export interface MultiagentFlags
{
    readonly workflows: boolean;
    readonly subagents: boolean;
    readonly advisor: boolean;
}

export const ADVISOR_MODEL = "claude-fable-5-1";

export const multiagentFlags = (config: AgentConfig): MultiagentFlags => ({
    workflows: config.multiagent?.workflows?.type === "enabled",
    subagents: config.multiagent?.subagents?.type === "enabled",
    advisor: config.multiagent?.advisor?.type === "enabled",
});

export const withMultiagent = (config: AgentConfig, flags: MultiagentFlags): AgentConfig =>
{
    const { multiagent: previous, ...rest } = config;

    if (!flags.workflows && !flags.subagents && !flags.advisor)
    {
        return rest;
    }

    return {
        ...rest,
        multiagent: {
            type: "multiagent_20261001",
            workflows: { type: flags.workflows ? "enabled" : "disabled" },
            subagents: flags.subagents ? { type: "enabled", predefined_agents: previous?.subagents?.predefined_agents ?? [{ type: "self" }] } : { type: "disabled" },
            advisor: flags.advisor ? { type: "enabled", model: previous?.advisor?.model ?? ADVISOR_MODEL } : { type: "disabled" },
        },
    };
};
