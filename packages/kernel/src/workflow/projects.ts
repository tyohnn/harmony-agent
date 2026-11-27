import { randomUUID } from "node:crypto";

import { workflowScheduleIssue, type Workflow, type WorkflowRun, type WorkflowRunStarter, type WorkflowVersion } from "@os-playground/agents";
import { inspectCode, missingApps, type Json } from "@os-playground/workflows";

import { listApps } from "../apps";
import type { KernelConfig } from "../config";

import { syncWorkflowAppEvents, type UnsubscribedEvent } from "./app-events";
import { launchWorkflowRun } from "./execute";
import { describeWorkflow, type Limits } from "./interpreter";

/**
 * 프로젝트의 워크플로를 올리고 실행을 여는 커널의 길(2026-11-26). 시스템 도구(`system-tools/workflow.ts`)와 다음에 설 화면 · 트리거가 함께 쓴다.
 *
 * ⚠ 올리기는 검사(`workflow.check`)와 같은 길을 지난다. 코드를 검사하고 격리된 엔진에서 정의를 읽은 뒤, 코드가 부르는 앱과 앱 이벤트 트리거의 앱이
 *    실행 주체(프로젝트를 만든 사람)가 추가한 앱인지 본다. `config.runner` 가 그 실행 주체여야 한다(`withSessionRunner`).
 * ⚠ 실행을 열면 곧바로 돌리기 시작한다(`launchWorkflowRun`). 부른 쪽은 끝을 기다리지 않고 실행 번호를 받는다.
 * ⚠ 버전 줄의 `apps` 는 화면에 보이고 트리거를 등록하는 재료이지 권한이 아니다. 실행기는 단계마다 실행 주체의 지금 앱과 권한을 다시 판정하고,
 *    올린 뒤에 지운 앱은 다음 단계부터 거절한다.
 * ⚠ 누가 올리고 실행할 수 있는지는 부르는 쪽이 정한다. 여기는 그 조직의 프로젝트 · 워크플로인지만 본다.
 */
/** 코드가 지나지 못한 까닭 하나. 검사(`inspectCode`)의 것이면 줄 번호가 있고, 정의 읽기의 것이면 없다 */
export interface SourceIssue
{
    readonly code: string;
    readonly message: string;
    readonly line?: number;
}

export type DeployOutcome =
    | { readonly kind: "ok"; readonly workflow: Workflow; readonly version: WorkflowVersion; readonly unsubscribed: ReadonlyArray<UnsubscribedEvent> }
    | { readonly kind: "invalid"; readonly issues: ReadonlyArray<SourceIssue> }
    | { readonly kind: "apps_missing"; readonly apps: ReadonlyArray<string> }
    | { readonly kind: "missing" };

export type StartOutcome =
    | { readonly kind: "ok"; readonly run: WorkflowRun }
    | { readonly kind: "disabled" }
    | { readonly kind: "missing" };

/** 올릴 때 읽는 정의의 해석기 한도. 검사 도구와 같은 값이다. 정의만 읽으므로 시간을 짧게 준다 */
export const DEFINE_LIMITS: Limits = { tickMs: 200, memoryBytes: 32 * 1024 * 1024 };

/** 코드를 검사하고 정의를 읽는다. 검사 도구와 올리기가 함께 쓴다 */
export const readWorkflowSource = async (source: string): Promise<{ readonly name: string; readonly triggers: WorkflowVersion["triggers"]; readonly apps: ReadonlyArray<string> } | { readonly issues: ReadonlyArray<SourceIssue> }> =>
{
    const inspected = inspectCode(source);
    if (!inspected.ok)
    {
        return { issues: inspected.issues };
    }

    const described = await describeWorkflow(source, DEFINE_LIMITS);
    if ("error" in described)
    {
        return { issues: [described.error] };
    }

    // ⚠ 코드의 검사는 cron 의 모양만 본다. 값의 범위와 시간대는 여기서 보고, 짚지 못할 일정은 올리지 않는다
    const scheduleIssues = described.definition.triggers.flatMap((trigger): ReadonlyArray<SourceIssue> =>
    {
        if (trigger.kind !== "schedule")
        {
            return [];
        }

        switch (workflowScheduleIssue(trigger))
        {
            case "bad_cron":
                return [{ code: "bad_schedule", message: `schedule 의 cron "${trigger.cron}" 이 범위를 벗어났어요. 분 0–59, 시 0–23, 일 1–31, 월 1–12, 요일 0–6 안의 값으로 적어 주세요.` }];
            case "bad_timezone":
                return [{ code: "bad_schedule", message: `schedule 의 시간대 "${trigger.timeZone}" 을 찾지 못했어요. 예: "Asia/Seoul"` }];
            case undefined:
                return [];
        }
    });
    if (scheduleIssues.length > 0)
    {
        return { issues: scheduleIssues };
    }

    return { name: described.definition.name, triggers: described.definition.triggers, apps: inspected.apps };
};

/** 코드 한 벌을 프로젝트에 올린다. 같은 이름이 있으면 다음 버전이 되고, 올리면 켜진다 */
export const deployProjectWorkflow = async (
    projectId: string,
    source: string,
    deployedBy: string | undefined,
    config: KernelConfig,
    now: Date = new Date(),
): Promise<DeployOutcome> =>
{
    if (await config.store.getProject(config.tenantId, projectId) === undefined)
    {
        return { kind: "missing" };
    }

    const read = await readWorkflowSource(source);
    if ("issues" in read)
    {
        return { kind: "invalid", issues: read.issues };
    }

    const added = (await listApps(config)).map((app) => app.id);
    const wanted = [...new Set([...read.apps, ...read.triggers.flatMap((trigger) => (trigger.kind === "app_event" ? [trigger.app] : []))])];
    const missing = missingApps(wanted, added);
    if (missing.length > 0)
    {
        return { kind: "apps_missing", apps: missing };
    }

    const deployed = await config.store.deployWorkflow(config.tenantId, {
        id: randomUUID(),
        projectId,
        name: read.name,
        source,
        triggers: read.triggers,
        apps: read.apps,
        ...(deployedBy === undefined ? {} : { deployedBy }),
        now: now.toISOString(),
    });

    if (deployed === undefined)
    {
        return { kind: "missing" };
    }

    // ⚠ 버전을 둔 뒤에 앱 이벤트 구독을 맞춘다. 앱에 닿지 못해도 버전은 그대로이고, 신청하지 못한 이름은 알린다
    return { kind: "ok", ...deployed, unsubscribed: await syncWorkflowAppEvents(deployed.workflow.id, config, now) };
};

/** 그 프로젝트의 워크플로 하나. 다른 프로젝트의 것이면 없는 것으로 답한다 */
export const projectWorkflow = async (projectId: string, workflowId: string, config: KernelConfig): Promise<Workflow | undefined> =>
{
    const found = await config.store.getWorkflow(config.tenantId, workflowId);

    return found?.projectId === projectId ? found : undefined;
};

/** 켜진 워크플로의 실행을 지금 버전으로 하나 연다. 꺼졌으면 열지 않는다 */
export const startProjectWorkflow = async (
    projectId: string,
    workflowId: string,
    input: Json,
    startedBy: WorkflowRunStarter,
    config: KernelConfig,
    now: Date = new Date(),
): Promise<StartOutcome> =>
{
    const workflow = await projectWorkflow(projectId, workflowId, config);
    if (workflow === undefined)
    {
        return { kind: "missing" };
    }

    if (!workflow.enabled)
    {
        return { kind: "disabled" };
    }

    const run = await config.store.startWorkflowRun(config.tenantId, { id: randomUUID(), workflowId, startedBy, input, now: now.toISOString() });

    // ⚠ 위에서 켜짐을 읽은 뒤 꺼졌으면 DB 가 열지 않는다(`startWorkflowRun` 은 같은 쓰기 안에서 켜짐을 본다)
    if (run === undefined)
    {
        return { kind: "disabled" };
    }

    await launchWorkflowRun(run, config);

    return { kind: "ok", run };
};

/** 켜고 끈다. 끄면 새 실행만 막고 이미 도는 실행은 그대로 둔다. 앱 이벤트 구독도 켜짐에 맞춰 신청하고 떼며, 신청하지 못한 것을 함께 돌려준다 */
export const switchProjectWorkflow = async (
    projectId: string,
    workflowId: string,
    enabled: boolean,
    config: KernelConfig,
    now: Date = new Date(),
): Promise<{ readonly workflow: Workflow; readonly unsubscribed: ReadonlyArray<UnsubscribedEvent> } | undefined> =>
{
    const workflow = await projectWorkflow(projectId, workflowId, config);
    const switched = workflow === undefined ? undefined : await config.store.setWorkflowEnabled(config.tenantId, workflowId, enabled, now.toISOString());

    return switched === undefined ? undefined : { workflow: switched, unsubscribed: await syncWorkflowAppEvents(switched.id, config, now) };
};
