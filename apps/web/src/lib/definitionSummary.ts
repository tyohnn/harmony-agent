import { BUILTIN_TOOLS, definitionParts, multiagentFlags, toolEnabled, webFetchDomains, type AgentConfig, type TriggerTemplate } from "@os-playground/agents";

/**
 * 게시본의 구성 가운데 받는 사람과 심사자가 먼저 봐야 할 것(2026-11-23 보안 리뷰). 마켓의 심사 화면과 조직 공유 · 마켓의 고용 화면이 함께 보인다.
 * 도구(켠 기본 제공 도구와 `web_fetch` 의 허용 도메인) · 트리거(종류 · 스케줄 · 말) · 멀티에이전트를 한 줄씩 짓는다.
 *
 * ⚠ 트리거는 받은 사람의 프로젝트에 꺼진 채 복사된다(커널의 `copyAgentTriggers`). 그래도 무엇이 복사되는지는 고용하기 전에 보여야 한다.
 */
export interface SummaryRow
{
    readonly label: string;
    readonly value: string;
}

const triggerText = (trigger: TriggerTemplate): string =>
{
    switch (trigger.kind)
    {
        case "schedule":
            return `스케줄러 · ${trigger.cron} (${trigger.timezone}) · 「${trigger.message}」`;
        case "webhook":
            return `웹훅 · 「${trigger.message}」`;
        case "app_event":
            return `앱 이벤트 · ${trigger.app_id} ${trigger.event} · 「${trigger.message}」`;
    }
};

const MULTIAGENT_LABELS = { workflows: "워크플로", subagents: "하위 에이전트", advisor: "어드바이저" } as const;

export const definitionSummary = (config: AgentConfig): ReadonlyArray<SummaryRow> =>
{
    const enabled = BUILTIN_TOOLS.filter((tool) => toolEnabled(config, tool.name));
    const domains = webFetchDomains(config);
    const flags = multiagentFlags(config);
    const multi = (Object.keys(MULTIAGENT_LABELS) as ReadonlyArray<keyof typeof MULTIAGENT_LABELS>).filter((key) => flags[key]).map((key) => MULTIAGENT_LABELS[key]);

    return [
        { label: "도구", value: enabled.length === 0 ? "없음" : enabled.map((tool) => tool.label).join(", ") },
        ...(toolEnabled(config, "web_fetch") ? [{ label: "가져올 수 있는 도메인", value: domains.length === 0 ? "제한 없음" : domains.join(", ") }] : []),
        ...definitionParts(config).triggers.map((trigger) => ({ label: "트리거", value: triggerText(trigger) })),
        { label: "멀티에이전트", value: multi.length === 0 ? "쓰지 않음" : multi.join(", ") },
    ];
};
