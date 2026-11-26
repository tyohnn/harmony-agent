import type { Json, Outcome, Trigger, WorkflowNode } from "@os-playground/workflows";

/**
 * 프로젝트의 워크플로와 그 버전 · 실행 · 단계의 줄(2026-11-26, `docs/decisions/2026-11-26-코드로-짠-워크플로.md`).
 * 코드의 규칙(노드 · 검사 · 다시 돌리기)은 `@os-playground/workflows` 가, 여기는 DB 에 남는 모양만 갖는다.
 *
 * - 워크플로는 프로젝트에 선다. 같은 프로젝트에서 이름이 같으면 같은 워크플로이고, 다시 올리면 다음 버전이 지금 버전이 된다.
 * - 올리면 켜진다(사람의 결정). 끄면 새 실행만 막고 이미 도는 실행은 그대로 둔다.
 * - 실행은 시작할 때의 버전을 고정한다. 도중에 새 버전을 올려도 그 실행은 처음 버전의 코드로 끝까지 돈다.
 * - 단계는 실행의 기록이다. 자리(`index`)마다 한 번만 붙고, 실행이 끝나면 더 붙지 않는다.
 */
export interface Workflow
{
    readonly id: string;
    readonly tenantId: string;
    readonly projectId: string;
    /** 코드의 `defineWorkflow({ name })`. 프로젝트 안에서 하나다 */
    readonly name: string;
    /** 지금 버전. 새 실행은 이 버전으로 돈다 */
    readonly version: number;
    readonly enabled: boolean;
    readonly createdAt: string;
    /** 마지막으로 올리거나 켜고 끈 때 */
    readonly updatedAt: string;
}

export interface WorkflowVersion
{
    readonly workflowId: string;
    readonly tenantId: string;
    readonly version: number;
    readonly source: string;
    /** 올릴 때 코드에서 읽은 트리거와 코드가 부르는 앱. 일정 · 웹훅을 걸고 권한을 보는 쪽이 코드를 다시 돌리지 않고 읽는다 */
    readonly triggers: ReadonlyArray<Trigger>;
    readonly apps: ReadonlyArray<string>;
    /** 올린 턴을 시작한 사람. 사람이 없는 턴이면 칸이 없다 */
    readonly deployedBy?: string;
    readonly createdAt: string;
}

export interface NewWorkflowVersion
{
    /** 이 프로젝트에 같은 이름의 워크플로가 없을 때 새 워크플로의 번호 */
    readonly id: string;
    readonly projectId: string;
    readonly name: string;
    readonly source: string;
    readonly triggers: ReadonlyArray<Trigger>;
    readonly apps: ReadonlyArray<string>;
    readonly deployedBy?: string;
    readonly now: string;
}

/**
 * 실행을 연 것. `manual` 은 도구(`workflow.run`)나 화면의 「실행」이다.
 *
 * ⚠ DB 의 짝: `supabase/migrations/20261126000000_workflows.sql` 의 `workflow_run.started_by` 검사. 한쪽을 고치면 다른 쪽도 함께 고친다.
 */
export const WORKFLOW_RUN_STARTERS = ["manual", "schedule", "webhook", "app_event"] as const;

export type WorkflowRunStarter = typeof WORKFLOW_RUN_STARTERS[number];

/**
 * 실행의 상태. 승인 · 잠들기 · 신호를 기다리는 동안도 `running` 이다. 무엇을 기다리는지는 마지막 단계가 말한다.
 *
 * ⚠ DB 의 짝: 같은 마이그레이션의 `workflow_run.status` 검사.
 */
export const WORKFLOW_RUN_STATUSES = ["running", "done", "failed"] as const;

export type WorkflowRunStatus = typeof WORKFLOW_RUN_STATUSES[number];

export interface WorkflowRun
{
    readonly id: string;
    readonly tenantId: string;
    readonly workflowId: string;
    /** 시작할 때 고정한 버전 */
    readonly version: number;
    readonly startedBy: WorkflowRunStarter;
    readonly input: Json;
    readonly status: WorkflowRunStatus;
    readonly startedAt: string;
    readonly endedAt?: string;
    /** 끝났으면 run 이 돌려준 값, 실패했으면 그 까닭 */
    readonly result?: Json;
    readonly error?: { readonly code: string; readonly message: string };
}

export interface NewWorkflowRun
{
    readonly id: string;
    readonly workflowId: string;
    readonly startedBy: WorkflowRunStarter;
    readonly input: Json;
    readonly now: string;
}

export type WorkflowRunEnd =
    | { readonly status: "done"; readonly result: Json }
    | { readonly status: "failed"; readonly error: { readonly code: string; readonly message: string } };

export interface WorkflowStep
{
    readonly index: number;
    readonly node: WorkflowNode;
    readonly outcome: Outcome;
    readonly at: string;
}

/** 목록의 한 줄. 워크플로마다 마지막 실행의 상태를 함께 싣는다 */
export interface WorkflowSummary extends Workflow
{
    readonly lastRun?: Pick<WorkflowRun, "id" | "status" | "startedAt">;
}
