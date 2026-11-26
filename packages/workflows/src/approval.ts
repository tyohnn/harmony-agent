import { LIMITS } from "./limits";

/** 승인 하나의 끝. 워크플로 코드는 `ctx.approve` 의 결과로 이것을 받는다 */
export type ApprovalResult = { readonly approved: true } | { readonly approved: false; readonly reason: "rejected" | "timeout" };

/**
 * 기다린 승인의 판정. 사람이 답했으면 그 답이고, 답 없이 7일(`LIMITS.waitMs`)을 기다렸으면 거절로 보고 다음으로 간다.
 * 그보다 짧으면 아직 기다리는 중이다(`undefined`).
 */
export const approvalOutcome = (answer: boolean | undefined, waitedMs: number): ApprovalResult | undefined =>
{
    if (answer !== undefined)
    {
        return answer ? { approved: true } : { approved: false, reason: "rejected" };
    }

    return waitedMs >= LIMITS.waitMs ? { approved: false, reason: "timeout" } : undefined;
};
