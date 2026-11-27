import { isProjectMaker, type Project, type Workflow, type WorkflowRun } from "@os-playground/agents";
import { Schema } from "effect";

import type { KernelConfig } from "../config";
import { projectOfSession } from "../runner";
import { projectWorkflow } from "../workflow/projects";

import type { ToolCaller } from "./registry";
import { turnStarterOf, workflowTurn } from "./starter";

/**
 * 워크플로 도구들이 함께 쓰는 문(2026-11-26). 모든 도구는 세션이 선 프로젝트의 것만 다룬다.
 * ⚠ 쓰는 도구는 프로젝트를 다루는 사람(만든 사람)이 시작한 턴이나 사람이 시작하지 않은 턴에서만 한다(`writable`).
 * ⚠ **워크플로가 맡긴 턴(`ctx.agent`)에서는 쓰지 못한다**(2026-11-27). 워크플로 → 에이전트 → 워크플로로 되먹여 사람 없는 실물 턴이 불어나지 않게 한다.
 */
export const NO_PROJECT = "프로젝트 안의 세션에서만 쓸 수 있어요. 워크플로는 프로젝트에 둬요.";

export const VIEW_ONLY = "이 프로젝트를 만든 사람이 시작한 턴에서만 할 수 있어요. 다른 조직원은 보기만 할 수 있어요.";

export const FROM_WORKFLOW = "워크플로가 맡긴 일 안에서는 워크플로를 올리거나 실행할 수 없어요. 결과는 마지막 답에 적어 주세요.";

export const NO_WORKFLOW = "그 워크플로를 찾지 못했어요. workflow_list 로 이름을 확인해 주세요.";

/** 세션이 선 프로젝트 */
export const sessionProject = async (caller: ToolCaller, config: KernelConfig): Promise<Project | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, caller.sessionId);

    return record === undefined ? undefined : projectOfSession(record, config);
};

/** 쓰는 도구의 문. 세션이 선 프로젝트를 찾고, 이 턴을 시작한 사람이 있으면 그 프로젝트를 다루는 사람인지 잰다 */
export const writable = async (caller: ToolCaller, config: KernelConfig): Promise<{ readonly project: Project; readonly starter: string | undefined } | { readonly refusal: string }> =>
{
    const project = await sessionProject(caller, config);
    if (project === undefined)
    {
        return { refusal: NO_PROJECT };
    }

    if (await workflowTurn(caller, config))
    {
        return { refusal: FROM_WORKFLOW };
    }

    const starter = await turnStarterOf(caller, config);
    if (starter !== undefined && !isProjectMaker(project, starter))
    {
        return { refusal: VIEW_ONLY };
    }

    return { project, starter };
};

/** 모델이 넘긴 워크플로(번호나 이름)를 그 프로젝트에서 찾는다 */
export const workflowIn = async (project: Project, ref: string, config: KernelConfig): Promise<Workflow | undefined> =>
    (await projectWorkflow(project.id, ref, config)) ?? (await config.store.listWorkflows(config.tenantId, project.id)).find((row) => row.name === ref.trim());

export const workflowRef = Schema.String.check(Schema.isMinLength(1)).annotate({ description: "워크플로의 이름이나 번호(workflow_list 의 답)" });

/** 프로젝트의 워크플로 하나의 실행. 다른 워크플로의 실행이면 `undefined` 다 */
export const runOf = async (workflow: Workflow, runId: string, config: KernelConfig): Promise<WorkflowRun | undefined> =>
{
    const run = await config.store.getWorkflowRun(config.tenantId, runId);

    return run?.workflowId === workflow.id ? run : undefined;
};
