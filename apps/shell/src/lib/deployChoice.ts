/**
 * 「에이전트 고용하기」 대화 상자(`components/agents/DeployAgentDialog`)의 순수 규칙(2026-11-11). DM 만들기와 팀 · 프로젝트에 에이전트를 더하는
 * 길이 이 대화 상자를 연다. 선택지은 조직의 에이전트(보관하지 않은 것)와 템플릿이고, 템플릿을 선택하면 먼저 조직의 에이전트로 만든 뒤 고용한다.
 */
export type DeployChoice =
    | { readonly kind: "agent"; readonly id: string; readonly name: string }
    | { readonly kind: "template"; readonly id: string; readonly name: string };

/** 선택기의 값. 에이전트와 템플릿의 번호가 겹치지 않게 갈래를 붙인다 */
export const choiceValue = (choice: DeployChoice): string => `${choice.kind}:${choice.id}`;

/** 선택지들. 조직의 에이전트(보관한 것은 빼고 이름 차례)가 먼저, 템플릿(받은 턴)이 뒤다 */
export const deployChoices = (
    agents: ReadonlyArray<{ readonly id: string; readonly name: string; readonly archived?: boolean }>,
    templates: ReadonlyArray<{ readonly key: string; readonly title: string }>,
): ReadonlyArray<DeployChoice> => [
    ...agents
        .filter((agent) => agent.archived !== true)
        .map((agent): DeployChoice => ({ kind: "agent", id: agent.id, name: agent.name }))
        .sort((left, right) => left.name.localeCompare(right.name, "ko")),
    ...templates.map((template): DeployChoice => ({ kind: "template", id: template.key, name: template.title })),
];

/** 고용한 에이전트 이름 칸. 사람이 고치기 전에는 선택한 것의 이름을 따르고, 고친 뒤에는 그대로 둔다 */
export const deploymentName = (typed: string | undefined, choice: DeployChoice | undefined): string => typed ?? choice?.name ?? "";
