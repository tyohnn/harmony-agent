import { AGENT_TOOLSET, decodeAgentConfig, type AgentConfig } from "@os-playground/agents";

/**
 * 구성 › 원본에서 고친 글을 설정으로 읽는다. JSON 이어야 하고 에이전트 정의의 모양(`AgentConfig`)이어야 한다.
 *
 * ⚠ 이 저장소에는 YAML 라이브러리가 없어 원본은 JSON 으로 고친다(Managed Agents 의 요청 본문과 같은 모양이다).
 * ⚠ 잘못된 글은 설정을 바꾸지 않는다. 화면은 이유를 칸 아래에 보이고 초안은 마지막으로 맞았던 그대로 둔다.
 * ⚠ 원본은 앱을 펼친 본문(`expandedBody`)이라, 펼친 칸(`mcp_servers` · `mcp_toolset` · `skills`)은 읽을 때 버린다. 에이전트 정의는 앱 번호만 적는다(2026-11-18).
 */
export type RawResult = { readonly ok: true; readonly config: AgentConfig } | { readonly ok: false; readonly error: string };

export const parseRawConfig = (text: string): RawResult =>
{
    let parsed: unknown;

    try
    {
        parsed = JSON.parse(text);
    }
    catch
    {
        return { ok: false, error: "JSON 형식이 아니에요. 따옴표와 쉼표, 괄호를 확인해 주세요." };
    }

    const decoded = decodeAgentConfig(parsed);

    return decoded._tag === "Some"
        ? { ok: true, config: { ...decoded.value, tools: decoded.value.tools.filter((tool) => tool.type === AGENT_TOOLSET), mcp_servers: [], skills: [] } }
        : { ok: false, error: "에이전트 설정의 형식이 아니에요. 이름 · 모델 · 도구 · 훅 칸을 확인해 주세요." };
};
