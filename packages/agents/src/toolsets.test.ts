import { describe, expect, it } from "vitest";

import { blankConfig } from "./definition";
import { agentToolset, customTools, fromDescription, mcpChoice, multiagentFlags, toolChoice, withAgentToolset, withAllTools, withCustomTool, withMcpChoice, withMcpServer, withMultiagent, withoutAgentToolset, withoutCustomTool, withoutMcpServer, withoutSkill, withSkill, withToolChoice, advisorModel, subagentIds, webFetchDomains, withAdvisorModel, withSubagentIds, withWebFetchDomains, withWorkflowAgentIds, workflowAgentIds } from "./toolsets";
import { decodeAgentConfig } from "./definition";

describe("도구 권한", () =>
{
    it("빈 정의는 웹 도구 둘(web_fetch · web_search)까지 기본 제공 도구를 모두 자동으로 켠다(사람이 정했다, 2026-11-06)", () =>
    {
        const config = blankConfig("리뷰어");

        expect(toolChoice(config, "bash")).toBe("auto");
        expect(toolChoice(config, "web_fetch")).toBe("auto");
        expect(toolChoice(config, "web_search")).toBe("auto");
    });

    it("한 도구의 권한은 그 도구의 줄 → 기본값 → Managed Agents 의 기본값(항상 허용) 순서로 정한다", () =>
    {
        const bare = { ...blankConfig("가"), tools: [{ type: "agent_toolset_20260401" as const }] };

        expect(toolChoice(bare, "read")).toBe("always_allow");
        expect(toolChoice(withToolChoice(bare, "bash", "always_ask"), "bash")).toBe("always_ask");
        expect(toolChoice(withToolChoice(bare, "bash", "always_ask"), "read")).toBe("always_allow");
    });

    it("도구 하나의 권한을 바꾸면 그 줄만 바뀌고, 모두 바꾸기는 도구마다의 줄을 삭제하고 기본값만 남긴다", () =>
    {
        const one = withToolChoice(blankConfig("가"), "web_fetch", "always_ask");

        expect(toolChoice(one, "web_fetch")).toBe("always_ask");
        expect(toolChoice(one, "web_search")).toBe("auto");

        const all = withAllTools(one, "always_allow");

        expect(all.tools).toEqual([{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "always_allow" } } }]);
        expect(toolChoice(withAllTools(one, "off"), "bash")).toBe("off");
    });

    it("기본 제공 도구 그룹을 빼면 모두 끈 것이고, 다시 더하면 빈 정의의 시작점으로 돌아간다", () =>
    {
        const without = withoutAgentToolset(blankConfig("가"));

        expect(toolChoice(without, "read")).toBe("off");
        expect(toolChoice(withAgentToolset(without), "read")).toBe("auto");
    });
});

describe("MCP 서버", () =>
{
    it("MCP 서버를 더하면 그 서버의 도구 그룹이 항상 묻기로 서고, 권한을 바꾸면 그 서버의 기본값이 바뀐다", () =>
    {
        const added = withMcpServer(blankConfig("가"), { name: "sentry", url: "https://mcp.sentry.dev/mcp" });

        expect(added.mcp_servers).toEqual([{ type: "url", name: "sentry", url: "https://mcp.sentry.dev/mcp" }]);
        expect(mcpChoice(added, "sentry")).toBe("always_ask");
        expect(mcpChoice(withMcpChoice(added, "sentry", "auto"), "sentry")).toBe("auto");
    });

    it("같은 이름으로 다시 더하면 주소만 바뀌고, 빼면 서버와 그 도구 그룹이 함께 빠진다", () =>
    {
        const once = withMcpServer(blankConfig("가"), { name: "linear", url: "https://a" });
        const twice = withMcpServer(withMcpChoice(once, "linear", "always_allow"), { name: "linear", url: "https://b" });

        expect(twice.mcp_servers).toEqual([{ type: "url", name: "linear", url: "https://b" }]);
        expect(mcpChoice(twice, "linear")).toBe("always_allow");
        expect(withoutMcpServer(twice, "linear")).toMatchObject({ mcp_servers: [], tools: [{ type: "agent_toolset_20260401" }] });
    });
});

describe("설명으로 짓는 초안", () =>
{
    it("첫 문장이 이름이 되고, 설명 전체가 설명과 시스템 프롬프트로 간다", () =>
    {
        const draft = fromDescription("코드를 리뷰하는 에이전트. 바꾼 이유를 항상 묻는다");

        expect(draft).toMatchObject({ name: "코드를 리뷰하는 에이전트", description: "코드를 리뷰하는 에이전트. 바꾼 이유를 항상 묻는다", system: "코드를 리뷰하는 에이전트. 바꾼 이유를 항상 묻는다" });
        expect(fromDescription("가".repeat(40)).name).toHaveLength(30);
    });
});

describe("커스텀 도구 · 스킬 · 멀티에이전트", () =>
{
    it("커스텀 도구는 같은 이름이면 바꾸고, 빼면 그 도구만 빠진다", () =>
    {
        const tool = { name: "get_weather", description: "도시의 날씨", input_schema: { type: "object", properties: { city: { type: "string" } } } };
        const added = withCustomTool(withCustomTool(blankConfig("가"), tool), { ...tool, description: "도시의 지금 날씨" });

        expect(customTools(added)).toEqual([{ type: "custom", ...tool, description: "도시의 지금 날씨" }]);
        expect(customTools(withoutCustomTool(added, "get_weather"))).toEqual([]);
        expect(withoutCustomTool(added, "get_weather").tools).toHaveLength(1);
    });

    it("스킬은 같은 번호를 두 번 더하지 않고, 빼면 그 스킬만 빠진다", () =>
    {
        const skill = { type: "anthropic" as const, skill_id: "xlsx" };
        const added = withSkill(withSkill(blankConfig("가"), skill), skill);

        expect(added.skills).toEqual([skill]);
        expect(withoutSkill(added, "xlsx").skills).toEqual([]);
    });

    it("멀티에이전트는 하나라도 켜면 세 칸을 모두 적고(끈 것은 끔으로), 셋 다 끄면 칸을 삭제한다", () =>
    {
        const on = withMultiagent(blankConfig("가"), { workflows: true, subagents: false, advisor: true });

        expect(on.multiagent).toEqual({ type: "multiagent_20261001", workflows: { type: "enabled" }, subagents: { type: "disabled" }, advisor: { type: "enabled", model: "claude-fable-5-1" } });
        expect(multiagentFlags(on)).toEqual({ workflows: true, subagents: false, advisor: true });
        expect(withMultiagent(on, { workflows: false, subagents: true, advisor: false }).multiagent?.subagents).toEqual({ type: "enabled", predefined_agents: [{ type: "self" }] });
        expect("multiagent" in withMultiagent(on, { workflows: false, subagents: false, advisor: false })).toBe(false);
    });
});

describe("web_fetch 의 허용 도메인", () =>
{
    it("도메인을 적으면 web_fetch 줄에 들고, 주소의 겉은 없애고 같은 것은 한 번만 둔다", () =>
    {
        const config = withWebFetchDomains(blankConfig("가"), [" https://Docs.Example.com/guide ", "docs.example.com", "", "github.com"]);

        expect(webFetchDomains(config)).toEqual(["docs.example.com", "github.com"]);
        expect(toolChoice(config, "web_fetch")).toBe("auto");
    });

    it("권한을 바꿔도 허용 도메인은 남고, 모두 바꾸기도 도메인 줄은 지키며, 비우면 줄이 사라진다", () =>
    {
        const config = withWebFetchDomains(blankConfig("가"), ["a.com"]);

        expect(webFetchDomains(withToolChoice(config, "web_fetch", "always_ask"))).toEqual(["a.com"]);
        expect(webFetchDomains(withAllTools(config, "off"))).toEqual(["a.com"]);
        expect(agentToolset(withWebFetchDomains(config, []))?.configs).toBeUndefined();
    });

    it("허용 도메인과 모델의 속도는 정의의 모양으로 읽힌다", () =>
    {
        const config = { ...withWebFetchDomains(blankConfig("가"), ["a.com"]), model: { id: "claude-opus-5-5", speed: "fast" as const } };

        expect(decodeAgentConfig(JSON.parse(JSON.stringify(config)))._tag).toBe("Some");
    });
});

describe("멀티에이전트의 명단", () =>
{
    it("서브에이전트를 켜면 명단을 바꿀 수 있고 자기 자신 줄은 그대로 둔다", () =>
    {
        const on = withMultiagent(blankConfig("가"), { workflows: false, subagents: true, advisor: false });
        const added = withSubagentIds(on, ["agent_1", "agent_1", " "]);

        expect(subagentIds(added)).toEqual(["agent_1"]);
        expect(added.multiagent?.subagents?.predefined_agents).toEqual([{ type: "self" }, "agent_1"]);
        expect(withSubagentIds(blankConfig("가"), ["agent_1"]).multiagent).toBeUndefined();
    });

    it("워크플로의 명단은 켜져 있을 때만 바뀌고, 껐다 켜도 남으며 비우면 칸이 사라진다", () =>
    {
        const on = withWorkflowAgentIds(withMultiagent(blankConfig("가"), { workflows: true, subagents: false, advisor: false }), ["agent_2"]);

        expect(workflowAgentIds(on)).toEqual(["agent_2"]);
        expect(workflowAgentIds(withMultiagent(on, { workflows: true, subagents: true, advisor: false }))).toEqual(["agent_2"]);
        expect(on.multiagent?.workflows?.type).toBe("enabled");
        expect(withWorkflowAgentIds(on, []).multiagent?.workflows).toEqual({ type: "enabled" });
    });

    it("어드바이저의 모델을 선택하면 그 모델로 서고, 꺼져 있으면 모델이 없다", () =>
    {
        const on = withMultiagent(blankConfig("가"), { workflows: false, subagents: false, advisor: true });

        expect(advisorModel(on)).toBe("claude-fable-5-1");
        expect(advisorModel(withAdvisorModel(on, "claude-haiku-5-5"))).toBe("claude-haiku-5-5");
        expect(advisorModel(blankConfig("가"))).toBeUndefined();
        expect(withAdvisorModel(blankConfig("가"), "claude-haiku-5-5").multiagent).toBeUndefined();
    });
});
