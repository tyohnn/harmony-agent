import { randomUUID } from "node:crypto";

import type { Workflow, WorkflowRun, WorkflowRunStarter } from "@os-playground/agents";
import { LIMITS, type Json } from "@os-playground/workflows";

import type { KernelConfig } from "../config";

import { launchWorkflowRun } from "./execute";

/**
 * 사람 없이 들어오는 길(일정 · 웹훅 · 앱 이벤트)이 실행을 하나 여는 곳(2026-11-27). `triggers.ts` 와 `app-events.ts` 가 함께 지난다.
 *
 * ⚠ 같은 트리거 번호 · 도는 실행의 수(`LIMITS.concurrentRuns`) · 켜짐은 DB 가 한 쓰기 안에서 가른다(`startTriggeredWorkflowRun`).
 */
export type TriggeredStart =
    | { readonly kind: "ran"; readonly run: WorkflowRun }
    | { readonly kind: "duplicate" }
    | { readonly kind: "disabled" }
    | { readonly kind: "busy" };

export const startTriggered = async (workflow: Workflow, startedBy: WorkflowRunStarter, input: Json, triggerKey: string, config: KernelConfig, now: Date): Promise<TriggeredStart> =>
{
    const started = await config.store.startTriggeredWorkflowRun(config.tenantId, {
        id: randomUUID(),
        workflowId: workflow.id,
        startedBy,
        input,
        triggerKey,
        maxRunning: LIMITS.concurrentRuns,
        now: now.toISOString(),
    });

    switch (started.kind)
    {
        case "ok":
            await launchWorkflowRun(started.run, config);

            return { kind: "ran", run: started.run };
        case "missing":
            return { kind: "disabled" };
        default:
            return started;
    }
};
