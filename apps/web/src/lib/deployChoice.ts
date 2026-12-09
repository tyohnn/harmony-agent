/**
 * 「에이전트 고용하기」 대화 상자(`components/agents/DeployAgentDialog`)의 순수 규칙(2026-11-11). 프로젝트에 에이전트를 더하는 길이 이 대화 상자를 연다.
 * 선택지는 내 에이전트(보관하지 않은 것)와 마켓플레이스의 에이전트다(2026-11-23). 마켓의 것을 고르면 사본 없이 그 게시본으로 고용한다.
 *
 * ⚠ 예전의 템플릿(골라서 내 정의를 먼저 만들던 길)은 걷었다. 템플릿은 운영이 올린 마켓 게시본이 되었다.
 */
export type DeployChoice =
    | { readonly kind: "agent"; readonly id: string; readonly name: string }
    | { readonly kind: "market"; readonly id: string; readonly name: string; readonly publisherName: string };

/** 선택기의 값. 내 에이전트와 마켓 게시본의 번호가 겹치지 않게 갈래를 붙인다 */
export const choiceValue = (choice: DeployChoice): string => `${choice.kind}:${choice.id}`;

/** 선택지들. 내 에이전트(보관한 것은 빼고 이름 차례)가 먼저, 마켓의 에이전트(받은 차례)가 뒤다 */
export const deployChoices = (
    agents: ReadonlyArray<{ readonly id: string; readonly name: string; readonly archived?: boolean }>,
    market: ReadonlyArray<{ readonly id: string; readonly name: string; readonly publisherName: string }>,
): ReadonlyArray<DeployChoice> => [
    ...agents
        .filter((agent) => agent.archived !== true)
        .map((agent): DeployChoice => ({ kind: "agent", id: agent.id, name: agent.name }))
        .sort((left, right) => left.name.localeCompare(right.name, "ko")),
    ...market.map((entry): DeployChoice => ({ kind: "market", id: entry.id, name: entry.name, publisherName: entry.publisherName })),
];

/** 고용한 에이전트 이름 칸. 사람이 고치기 전에는 선택한 것의 이름을 따르고, 고친 뒤에는 그대로 둔다 */
export const deploymentName = (typed: string | undefined, choice: DeployChoice | undefined): string => typed ?? choice?.name ?? "";
