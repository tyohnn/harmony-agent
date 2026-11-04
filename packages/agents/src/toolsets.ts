import { AGENT_TOOLSET, blankConfig, type AgentConfig, type AgentToolset, type McpToolset, type PermissionPolicy } from "./definition";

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

/** 기본 제공 도구 여덟. 이름은 Managed Agents 의 것이고, `sdk` 는 같은 일을 하는 클로드 코드의 도구다 */
export const BUILTIN_TOOLS = [
    { name: "bash", label: "bash 명령 실행", sdk: "Bash" },
    { name: "read", label: "파일 읽기", sdk: "Read" },
    { name: "write", label: "파일 쓰기", sdk: "Write" },
    { name: "edit", label: "파일 내 문자열 교체", sdk: "Edit" },
    { name: "glob", label: "파일 패턴 매칭", sdk: "Glob" },
    { name: "grep", label: "정규식으로 텍스트 검색", sdk: "Grep" },
    { name: "web_fetch", label: "URL 콘텐츠 가져오기", sdk: "WebFetch" },
    { name: "web_search", label: "웹 검색", sdk: "WebSearch" },
] as const;

type Toolset = AgentToolset | McpToolset;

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

const replaceTool = (config: AgentConfig, match: (tool: Toolset) => boolean, next: Toolset): AgentConfig =>
    ({ ...config, tools: config.tools.some(match) ? config.tools.map((tool) => (match(tool) ? next : tool)) : [...config.tools, next] });

const isAgentToolset = (tool: Toolset): boolean => tool.type === AGENT_TOOLSET;

export const withToolChoice = (config: AgentConfig, name: string, choice: ToolChoice): AgentConfig =>
    replaceTool(config, isAgentToolset, withConfig(agentToolset(config) ?? { type: AGENT_TOOLSET }, name, choice));

/** 기본 제공 도구를 모두 같은 권한으로. 도구마다의 줄을 지우고 기본값만 남긴다 */
export const withAllTools = (config: AgentConfig, choice: ToolChoice): AgentConfig =>
    replaceTool(config, isAgentToolset, { type: AGENT_TOOLSET, default_config: asConfig(choice) });

export const withoutAgentToolset = (config: AgentConfig): AgentConfig => ({ ...config, tools: config.tools.filter((tool) => !isAgentToolset(tool)) });

/** 기본 제공 도구 묶음을 다시 더한다. 빈 정의와 같은 시작점(자동, 웹 도구 끔)이다 */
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
    const isServer = (tool: Toolset): boolean => tool.type === "mcp_toolset" && tool.mcp_server_name === server;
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
