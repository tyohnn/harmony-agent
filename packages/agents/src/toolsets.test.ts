import { describe, expect, it } from "vitest";

import { blankConfig } from "./definition";
import { agentToolset, fromDescription, multiagentFlags, toolEnabled, withAgentToolset, withMultiagent, withoutAgentToolset, withToolEnabled, advisorModel, subagentIds, webFetchDomains, withAdvisorModel, withSubagentIds, withWebFetchDomains, withWorkflowAgentIds, workflowAgentIds } from "./toolsets";
import { decodeAgentConfig, storedConfig } from "./definition";

describe("기본 제공 도구의 켜기와 끄기", () =>
{
    it("빈 에이전트 정의는 웹 도구 둘(web_fetch · web_search)까지 기본 제공 도구를 모두 켜고 권한 칸을 적지 않는다 — 권한은 배포된 에이전트가 정한다(2026-11-18)", () =>
    {
        const config = blankConfig("리뷰어");

        expect(config.tools).toEqual([{ type: "agent_toolset_20260401", default_config: { enabled: true } }]);
        expect(toolEnabled(config, "web_fetch")).toBe(true);
        expect(toolEnabled(config, "web_search")).toBe(true);
    });

    it("한 도구가 켜졌는지는 그 도구의 줄 → 기본값 → 켬 차례로 정한다", () =>
    {
        const bare = { ...blankConfig("가"), tools: [{ type: "agent_toolset_20260401" as const }] };

        expect(toolEnabled(bare, "read")).toBe(true);
        expect(toolEnabled(withToolEnabled(bare, "bash", false), "bash")).toBe(false);
        expect(toolEnabled(withToolEnabled(bare, "bash", false), "read")).toBe(true);
        expect(toolEnabled({ ...bare, tools: [{ type: "agent_toolset_20260401" as const, default_config: { enabled: false } }] }, "read")).toBe(false);
    });

    it("기본 제공 도구 묶음을 빼면 모두 끈 것이고, 다시 더하면 빈 에이전트 정의의 시작점으로 돌아간다", () =>
    {
        const without = withoutAgentToolset(blankConfig("가"));

        expect(toolEnabled(without, "read")).toBe(false);
        expect(toolEnabled(withAgentToolset(without), "read")).toBe(true);
    });
});

describe("옛 버전의 에이전트 정의", () =>
{
    it("MCP 서버 · 커스텀 도구 · 스킬 · 도구 권한 칸이 남아 있어도 읽히고, 그 칸은 버린다 — 데이터가 없어 옮기지 않고 걷었다(2026-11-18)", () =>
    {
        const legacy = {
            ...blankConfig("옛"),
            tools: [
                { type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } }, configs: [{ name: "bash", enabled: true, permission_policy: { type: "always_ask" } }] },
                { type: "mcp_toolset", mcp_server_name: "linear", default_config: { enabled: true } },
                { type: "custom", name: "get_weather", description: "날씨", input_schema: {} },
            ],
            mcp_servers: [{ type: "url", name: "linear", url: "https://mcp.linear.app/mcp" }],
            skills: [{ type: "anthropic", skill_id: "pdf" }],
        };
        const read = decodeAgentConfig(JSON.parse(JSON.stringify(legacy)));

        expect(read._tag === "Some" ? read.value : undefined).toEqual({
            ...blankConfig("옛"),
            tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true }, configs: [{ name: "bash", enabled: true }] }],
        });
    });

    it("DB 에 저장된 에이전트 정의를 읽을 때도 걷은 칸을 버리고, 모양이 깨진 것은 그대로 둔다", () =>
    {
        const stored = { ...blankConfig("옛"), skills: [{ type: "anthropic", skill_id: "pdf" }] };

        expect(storedConfig(stored)).toEqual(blankConfig("옛"));
    });
});

describe("설명으로 짓는 초안", () =>
{
    it("첫 문장이 이름이 되고, 설명 전체가 설명과 시스템 프롬프트로 간다", () =>
    {
        const draft = fromDescription("코드를 리뷰하는 에이전트. 바꾼 이유를 늘 묻는다");

        expect(draft).toMatchObject({ name: "코드를 리뷰하는 에이전트", description: "코드를 리뷰하는 에이전트. 바꾼 이유를 늘 묻는다", system: "코드를 리뷰하는 에이전트. 바꾼 이유를 늘 묻는다" });
        expect(fromDescription("가".repeat(40)).name).toHaveLength(30);
    });
});

describe("멀티에이전트", () =>
{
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
    it("도메인을 적으면 web_fetch 줄에 들고, 주소의 겉은 걷고 같은 것은 한 번만 둔다", () =>
    {
        const config = withWebFetchDomains(blankConfig("가"), [" https://Docs.Example.com/guide ", "docs.example.com", "", "github.com"]);

        expect(webFetchDomains(config)).toEqual(["docs.example.com", "github.com"]);
        expect(toolEnabled(config, "web_fetch")).toBe(true);
    });

    it("도구를 끄고 켜도 허용 도메인은 남고, 비우면 줄이 사라진다", () =>
    {
        const config = withWebFetchDomains(blankConfig("가"), ["a.com"]);

        expect(webFetchDomains(withToolEnabled(withToolEnabled(config, "web_fetch", false), "web_fetch", true))).toEqual(["a.com"]);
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
