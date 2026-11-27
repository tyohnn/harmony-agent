import { hookBodyValue } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { verifyHook, type HookHeaders } from "../hooks";

import { signalWorkflowRun } from "./waits";

/**
 * 밖에서 서명해 넣는 신호(2026-11-27). 견적 회신처럼 상대가 정해진 신호를 보내는 쪽이 실행 번호를 함께 보내, 그 실행 하나의 `ctx.waitFor(이름)` 에 넣는다.
 * 창구는 `POST /api/workflows/[id]/runs/[runId]/signals/[name]` 이고 본문이 신호의 값이다(JSON 이면 읽은 값, 아니면 글).
 *
 * ⚠ 서명은 그 워크플로의 웹훅 비밀로 확인한다(`triggers.ts` 의 `projectWorkflowHookSecret`). 없는 워크플로 · 비밀이 없는 워크플로 · 틀린 서명은 모두 같은 거절이다.
 * ⚠ 실행이 없거나 다른 워크플로의 실행이면 서명을 확인한 뒤에만 `missing` 으로 답한다. 서명 없이 실행 번호를 엿보지 못한다.
 * ⚠ 코드가 `ctx.waitFor(이름, { external: true })` 로 밝힌 자리에만 들어간다. 웹훅을 보내라고 넘긴 비밀이 안쪽의 확인 자리까지 채우지 못하게 한다(보안 점검 2026-11-27).
 * ⚠ 같은 `webhook-id` 는 한 번만 들어간다. 들어간 자리에 배달 번호를 적고, 다시 오면 `duplicate` 로 답해 같은 이름의 다음 자리를 채우지 않는다.
 *    동시에 겹쳐 와도 DB 가 한 실행에 한 자리만 닫게 하고(`workflow_wait_delivery`), 진 쪽은 다시 읽어 `duplicate` 로 답한다.
 */
export type WorkflowSignalResult =
    | { readonly kind: "rejected" }
    | { readonly kind: "delivered"; readonly index: number }
    | { readonly kind: "duplicate" }
    | { readonly kind: "missing" }
    | { readonly kind: "no_wait" }
    | { readonly kind: "ended" };

/** 밖에서 넣은 신호의 배달 번호. 기다림의 답한 이 칸에 적는다 */
const deliveryOf = (headers: HookHeaders): string => `webhook:${headers.id ?? ""}`;

export const receiveWorkflowSignal = async (
    target: { readonly workflowId: string; readonly runId: string; readonly signal: string },
    request: { readonly headers: HookHeaders; readonly body: string },
    config: KernelConfig,
    now: Date = new Date(),
): Promise<WorkflowSignalResult> =>
{
    const workflow = await config.store.getWorkflow(config.tenantId, target.workflowId);
    const secret = workflow === undefined ? undefined : await config.store.getWorkflowHookSecret(config.tenantId, workflow.id);

    if (secret === undefined || verifyHook(secret, request.headers, request.body, now) !== "ok")
    {
        return { kind: "rejected" };
    }

    const run = await config.store.getWorkflowRun(config.tenantId, target.runId);

    if (run === undefined || run.workflowId !== target.workflowId)
    {
        return { kind: "missing" };
    }

    const delivery = deliveryOf(request.headers);
    const delivered = async (): Promise<boolean> => (await config.store.listWorkflowWaits(config.tenantId, run.id)).some((wait) => wait.answeredBy === delivery);

    if (await delivered())
    {
        return { kind: "duplicate" };
    }

    const answer = await signalWorkflowRun(run.id, target.signal, hookBodyValue(request.body), config, now, delivery);

    switch (answer.kind)
    {
        case "ok":
            return { kind: "delivered", index: answer.wait.index };
        case "ended":
            return { kind: "ended" };
        default:
            // 기다리는 자리가 없거나 그 사이 다른 답이 닫았다. 같은 배달이 겹쳐 와 DB 에 진 것이면 `duplicate` 다
            return await delivered() ? { kind: "duplicate" } : { kind: "no_wait" };
    }
};
