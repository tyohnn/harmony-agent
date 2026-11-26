import { describeNode, type Outcome, type WorkflowNode } from "./node";
import { canonicalJson, type Json } from "./json";
import { LIMITS } from "./limits";

/** 끝난 단계 하나. 실행의 기록은 이것의 차례 있는 목록이다 */
export interface Step
{
    readonly node: WorkflowNode;
    readonly outcome: Outcome;
}

/**
 * 다시 돌리는 코드가 `index` 번째로 낸 ctx 노드를 어떻게 다룰지.
 *
 * - `replay`: 이미 끝난 단계다. 실행하지 않고 기록된 결과를 돌려준다.
 * - `new`: 기록 끝 다음의 새 단계다. 커널이 실행해 기록에 더한다.
 * - `diverged`: 기록과 다른 노드다. 코드가 결정적이지 않다는 뜻이라 실행을 실패로 닫는다.
 * - `over_limit`: 단계 수의 상한(`LIMITS.steps`)을 넘었다. 실행을 실패로 닫는다.
 */
export type ReplayDecision =
    | { readonly kind: "replay"; readonly outcome: Outcome }
    | { readonly kind: "new" }
    | { readonly kind: "diverged"; readonly expected: string; readonly got: string }
    | { readonly kind: "over_limit" };

const nodeKey = (node: WorkflowNode): string => canonicalJson(node as unknown as Json);

/**
 * 다시 돌리기의 판정 하나(Temporal 의 방식). 코드는 늘 처음부터 다시 돌고, 끝난 노드는 기록에서 답한다.
 * ⚠ 같은 노드인지는 종류 · 이름 · 입력을 모두 키 차례 없는 JSON 으로 견준다. 입력 하나만 달라도 다른 노드다.
 */
export const decideReplay = (journal: ReadonlyArray<Step>, index: number, node: WorkflowNode): ReplayDecision =>
{
    const recorded = journal[index];
    if (recorded !== undefined)
    {
        return nodeKey(recorded.node) === nodeKey(node)
            ? { kind: "replay", outcome: recorded.outcome }
            : { kind: "diverged", expected: describeNode(recorded.node), got: describeNode(node) };
    }

    return index >= LIMITS.steps ? { kind: "over_limit" } : { kind: "new" };
};
