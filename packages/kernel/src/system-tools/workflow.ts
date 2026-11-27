import type { Workflow, WorkflowRun, WorkflowStep, WorkflowWait } from "@os-playground/agents";
import { isJson, LIMITS, type Json } from "@os-playground/workflows";
import { Schema } from "effect";

import type { KernelConfig } from "../config";
import { withSessionRunner } from "../runner";
import type { UnsubscribedEvent, WorkflowSubscribeFailure } from "../workflow/app-events";
import { deployProjectWorkflow, readWorkflowSource, startProjectWorkflow, switchProjectWorkflow, type SourceIssue } from "../workflow/projects";

import { fail, ok } from "./channel";
import { defineTool, type SystemTool, type ToolOutcome } from "./registry";
import { NO_PROJECT, NO_WORKFLOW, sessionProject, workflowIn, workflowRef, writable } from "./workflow-gate";
import { WORKFLOW_HOOK_TOOLS } from "./workflow-hooks";
import { WORKFLOW_WAIT_TOOLS } from "./workflow-waits";

/**
 * 워크플로의 시스템 도구(2026-11-26). 에이전트는 기본 스킬 `harmony:workflow` 를 따라 코드를 쓰고 이 도구들로 검사하고 올리고 돌린다.
 *
 * - `workflow.check`(읽기): 올리기 전의 검사. 격리된 엔진에서 모듈의 맨 위 코드만 돌려 정의를 읽고, `run` 은 부르지 않으며, 바깥에 닿지 않는다.
 * - `workflow.deploy`: 검사를 지난 코드를 세션이 선 프로젝트에 올린다. 같은 이름이면 다음 버전이 되고 켜진다.
 * - `workflow.list` · `workflow.get` · `workflow.runs`(읽기): 프로젝트의 워크플로 · 지금 버전의 코드 · 실행과 단계.
 * - `workflow.run` · `workflow.pause` · `workflow.resume`: 실행을 열고, 끄고 켠다.
 * - `workflow.approve` · `workflow.signal`: 기다리는 실행에 승인의 답과 신호를 넣는다(`workflow-waits.ts`).
 * - `workflow.webhook`: `webhook()` 을 둔 워크플로의 웹훅 주소와 비밀을 알려 준다(`workflow-hooks.ts`).
 *
 * ⚠ 워크플로는 프로젝트에 둔다(2026-11-26, 사람의 결정). 모든 도구는 세션이 선 프로젝트의 것만 다루고, 프로젝트 밖의 세션이면 거절한다.
 * ⚠ 쓰는 도구는 프로젝트를 다루는 사람(만든 사람, `isProjectMaker`)이 시작한 턴이나 사람이 시작하지 않은 턴에서만 한다. 다른 조직원이 시작한 턴은 보기만 한다.
 * ⚠ 코드가 부르는 앱은 실행 주체(프로젝트를 만든 사람)가 추가한 앱이어야 올라간다. 워크플로의 도구 노드는 그 사람의 연결로 돌기 때문이다.
 * ⚠ 검사의 시간 한도는 실행의 한 번 돌리기보다 짧다(`DEFINE_LIMITS`). 해석기는 커널 프로세스에서 동기로 돌기 때문이다.
 * ⚠ 도구의 답은 모델이 사람에게 옮기는 글이라 해요체로 쓴다.
 */

/** 실행 기록에 싣는 값 하나의 글자 수 상한. 넘으면 앞부분과 전체 길이만 싣는다 */
export const VALUE_PREVIEW = 1000;

/** 한 번에 돌려주는 실행의 수 */
const RUNS_LIMIT = 20;

const issueLine = (issue: SourceIssue): string => `${issue.line === undefined ? "" : `${issue.line}번째 줄: `}${issue.message} (${issue.code})`;

const failedCheck = (issues: ReadonlyArray<SourceIssue>): ToolOutcome => fail(`검사를 지나지 못했어요. 고친 뒤 다시 검사해 주세요.\n${issues.map(issueLine).join("\n")}`);

/** 큰 값은 앞부분만 싣는다. 실행 기록이 모델의 컨텍스트를 채우지 않게 한다 */
export const previewOf = (value: Json): Json =>
{
    const text = JSON.stringify(value);

    return text.length <= VALUE_PREVIEW ? value : `${text.slice(0, VALUE_PREVIEW)}… (전체 ${text.length}자)`;
};


const workflowLine = (workflow: Workflow): Readonly<Record<string, unknown>> =>
    ({ id: workflow.id, name: workflow.name, version: workflow.version, enabled: workflow.enabled, updatedAt: workflow.updatedAt });

// ux-writing: 에이전트가 사람에게 그대로 옮기는 글. 무엇을 고치면 다시 신청되는지까지 적는다
const UNSUBSCRIBED_TEXT: Readonly<Record<WorkflowSubscribeFailure, string>> = {
    "missing-app": "프로젝트를 만든 사람이 추가한 앱이 아니에요. 앱을 추가한 뒤 다시 올리거나 켜 주세요.",
    permission: "앱에 에이전트 실행 권한이 없어요. 앱의 권한에서 허용한 뒤 다시 올리거나 켜 주세요.",
    unsupported: "이벤트를 보내지 않는 앱이에요.",
    "unknown-event": "앱이 보내지 않는 이벤트예요. appEvent() 의 이벤트 이름을 확인해 주세요.",
    unreachable: "앱에 연결하지 못했어요. 잠시 뒤 다시 올리거나 켜 주세요.",
    callback: "앱이 이 워크플로의 주소를 확인하지 못했어요. 앱에서 닿는 주소인지 확인해 주세요.",
    invalid: "앱이 구독 요청을 받지 않았어요.",
    forbidden: "앱이 구독을 허락하지 않았어요.",
    rejected: "앱이 구독을 거절했어요. 잠시 뒤 다시 올리거나 켜 주세요.",
};

/** 앱에 신청하지 못한 구독. 까닭의 코드(`reason`)와 사람에게 옮길 글(`message`)을 함께 싣고, 없으면 칸을 싣지 않는다 */
const unsubscribedLine = (unsubscribed: ReadonlyArray<UnsubscribedEvent>): Readonly<Record<string, unknown>> =>
    (unsubscribed.length === 0 ? {} : { unsubscribed: unsubscribed.map((item) => ({ app: item.app, event: item.event, reason: item.reason, message: UNSUBSCRIBED_TEXT[item.reason] })) });

const stepLine = (step: WorkflowStep): Readonly<Record<string, unknown>> => ({
    index: step.index,
    node: step.node.kind === "tool" ? { kind: "tool", app: step.node.app, tool: step.node.tool, input: previewOf(step.node.input) } : { ...step.node, ...("input" in step.node ? { input: previewOf(step.node.input) } : {}) },
    outcome: step.outcome.ok ? { ok: true, value: previewOf(step.outcome.value) } : step.outcome,
    at: step.at,
});

/** 실행이 지금 기다리는 자리. 승인은 제목, 신호는 이름, 에이전트는 맡은 에이전트의 이름과 그때까지 기다리는지를 싣는다 */
const waitLine = (wait: WorkflowWait): Readonly<Record<string, unknown>> =>
{
    switch (wait.kind)
    {
        case "approve":
            return { index: wait.index, kind: "approve", title: wait.name, until: wait.deadline };
        case "signal":
            return { index: wait.index, kind: "signal", signal: wait.name, until: wait.deadline };
        case "agent":
            return { index: wait.index, kind: "agent", agent: wait.name, until: wait.deadline };
    }
};

const runLine = (run: WorkflowRun, steps: ReadonlyArray<WorkflowStep>, waits: ReadonlyArray<WorkflowWait>): Readonly<Record<string, unknown>> => ({
    id: run.id,
    version: run.version,
    status: run.status,
    startedBy: run.startedBy,
    startedAt: run.startedAt,
    ...(run.endedAt === undefined ? {} : { endedAt: run.endedAt }),
    input: previewOf(run.input),
    ...(run.status === "done" && run.result !== undefined ? { result: previewOf(run.result) } : {}),
    ...(run.error === undefined ? {} : { error: run.error }),
    steps: steps.map(stepLine),
    ...(run.status === "running" ? { waiting: waits.filter((wait) => wait.closedAt === undefined).map(waitLine) } : {}),
});

export const workflowCheck = defineTool({
    name: "workflow.check",
    // ux-writing: 모델이 읽는 도구 설명
    description: "워크플로 코드를 올리기 전에 검사한다. source 는 \"@harmony/workflow\" 의 defineWorkflow 를 export default 하는 코드 전체다. 통과하면 이름 · 트리거 · 코드가 부르는 앱(ctx.tools.<앱>)을 돌려준다. 금지된 이름(fetch · Date · Math.random 등) · 다른 모듈의 import · 숨긴 앱 이름 · 64KB 초과 · 문법 오류 · defineWorkflow 모양이 아니면 줄 번호와 고칠 길을 담아 실패한다. run 은 부르지 않고 격리된 엔진에서 맨 위 코드만 돌려 정의를 읽는다. 쓰는 법은 기본 스킬 harmony:workflow 에 있다.",
    input: Schema.Struct({
        // 글자 수 상한은 64KB 를 조금 넘긴 값이다. 정확한 한도(UTF-8 바이트)는 inspectCode 가 재고 too_large 로 알린다
        source: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(LIMITS.codeBytes + 1)).annotate({ description: "워크플로 코드 전체(TypeScript 나 JavaScript)" }),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input) =>
    {
        const read = await readWorkflowSource(input.source);

        return "issues" in read ? failedCheck(read.issues) : ok({ name: read.name, triggers: read.triggers, apps: read.apps });
    },
});

export const workflowDeploy = defineTool({
    name: "workflow.deploy",
    // ux-writing: 모델이 읽는 도구 설명
    description: "검사를 지난 워크플로 코드를 이 세션의 프로젝트에 올린다. 같은 프로젝트에 같은 이름(defineWorkflow 의 name)이 있으면 새 워크플로가 아니라 다음 버전이 되고, 이미 도는 실행은 처음 버전으로 끝까지 돈다. 올리면 바로 켜지고 appEvent 마다 앱에 구독을 신청한다. 신청하지 못한 것은 unsubscribed 에 앱 · 이벤트 · 까닭(message 는 사람에게 그대로 옮길 글)으로 알리고, 그 이벤트로는 실행이 열리지 않는다. 코드가 부르는 앱과 appEvent 트리거의 앱은 프로젝트를 만든 사람이 추가한 앱이어야 하고, 아니면 그 앱들을 알리며 올리지 않는다. 먼저 workflow_check 로 검사한다. 프로젝트를 만든 사람이 시작한 턴이나 사람이 시작하지 않은 턴에서만 한다. 워크플로 · 버전 · 트리거 · 앱을 돌려준다.",
    input: Schema.Struct({
        source: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(LIMITS.codeBytes + 1)).annotate({ description: "workflow_check 를 지난 워크플로 코드 전체" }),
    }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const gate = await writable(caller, config);
        if ("refusal" in gate)
        {
            return fail(gate.refusal);
        }

        const outcome = await deployProjectWorkflow(gate.project.id, input.source, gate.starter, await withSessionRunner(caller.sessionId, config, gate.starter ?? null));

        switch (outcome.kind)
        {
            case "ok":
                return ok({ workflow: workflowLine(outcome.workflow), triggers: outcome.version.triggers, apps: outcome.version.apps, ...unsubscribedLine(outcome.unsubscribed) });
            case "invalid":
                return failedCheck(outcome.issues);
            case "apps_missing":
                return fail(`프로젝트를 만든 사람이 추가하지 않은 앱을 써서 올리지 못했어요: ${outcome.apps.join(", ")}. 그 사람이 앱을 추가하거나, 코드에서 그 앱을 빼 주세요.`);
            case "missing":
                return fail(NO_PROJECT);
        }
    },
});

export const workflowList = defineTool({
    name: "workflow.list",
    // ux-writing: 모델이 읽는 도구 설명
    description: "이 세션의 프로젝트에 올린 워크플로를 읽는다. 워크플로마다 번호 · 이름 · 지금 버전 · 켜짐 · 마지막 실행(번호 · 상태 running/done/failed · 시작한 때)이 있다. enabled 로 켜진 것이나 꺼진 것만 고른다. 번호는 사람에게 말하지 않고 이름으로 부른다.",
    input: Schema.Struct({ enabled: Schema.optionalKey(Schema.Boolean.annotate({ description: "true 면 켜진 것만, false 면 꺼진 것만. 비우면 모두" })) }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const project = await sessionProject(caller, config);
        if (project === undefined)
        {
            return fail(NO_PROJECT);
        }

        const workflows = (await config.store.listWorkflows(config.tenantId, project.id)).filter((row) => input.enabled === undefined || row.enabled === input.enabled);

        return ok({ workflows: workflows.map((row) => ({ ...workflowLine(row), ...(row.lastRun === undefined ? {} : { lastRun: row.lastRun }) })) });
    },
});

export const workflowGet = defineTool({
    name: "workflow.get",
    // ux-writing: 모델이 읽는 도구 설명
    description: "이 세션의 프로젝트의 워크플로 하나를 읽는다. 지금 버전의 코드 · 트리거 · 부르는 앱 · 올린 때를 돌려준다. 고쳐 올리려면 이 코드를 고쳐 workflow_check 와 workflow_deploy 를 다시 부른다.",
    input: Schema.Struct({ workflow: workflowRef }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const project = await sessionProject(caller, config);
        if (project === undefined)
        {
            return fail(NO_PROJECT);
        }

        const workflow = await workflowIn(project, input.workflow, config);
        const version = workflow === undefined ? undefined : await config.store.getWorkflowVersion(config.tenantId, workflow.id, workflow.version);
        if (workflow === undefined || version === undefined)
        {
            return fail(NO_WORKFLOW);
        }

        return ok({ workflow: workflowLine(workflow), source: version.source, triggers: version.triggers, apps: version.apps, deployedAt: version.createdAt });
    },
});

export const workflowRun = defineTool({
    name: "workflow.run",
    // ux-writing: 모델이 읽는 도구 설명
    description: "이 세션의 프로젝트의 켜진 워크플로를 지금 버전으로 한 번 시작하고 실행 번호를 돌려준다. input 은 run 이 받는 값(JSON)이고 비우면 {} 다. 꺼진 워크플로는 시작하지 않는다(workflow_resume 으로 켠다). 진행은 workflow_runs 로 본다. 프로젝트를 만든 사람이 시작한 턴이나 사람이 시작하지 않은 턴에서만 한다.",
    input: Schema.Struct({
        workflow: workflowRef,
        input: Schema.optionalKey(Schema.Unknown.annotate({ description: "run 의 입력(JSON). 비우면 {}" })),
    }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const gate = await writable(caller, config);
        if ("refusal" in gate)
        {
            return fail(gate.refusal);
        }

        const value = input.input ?? {};
        if (!isJson(value))
        {
            return fail("input 은 JSON 으로 적을 수 있는 값이어야 해요.");
        }

        const workflow = await workflowIn(gate.project, input.workflow, config);
        const outcome = workflow === undefined ? { kind: "missing" as const } : await startProjectWorkflow(gate.project.id, workflow.id, value, "manual", config);

        switch (outcome.kind)
        {
            case "ok":
                return ok({ run: { id: outcome.run.id, workflow: workflow?.name, version: outcome.run.version, status: outcome.run.status, startedAt: outcome.run.startedAt } });
            case "disabled":
                return fail("꺼진 워크플로라 시작하지 않았어요. workflow_resume 으로 켠 뒤 다시 시작해 주세요.");
            case "missing":
                return fail(NO_WORKFLOW);
        }
    },
});

export const workflowRuns = defineTool({
    name: "workflow.runs",
    // ux-writing: 모델이 읽는 도구 설명
    description: `이 세션의 프로젝트의 워크플로 하나의 실행을 최근 것부터 읽는다. 실행마다 상태(running · done · failed) · 버전 · 연 것 · 시작과 끝의 때 · 입력 · 결과나 오류 · 단계(자리 · 노드 · 결과 · 시각)가 있고, 도는 실행이면 지금 기다리는 자리(waiting: 승인의 제목 · 신호의 이름 · 맡은 에이전트의 이름과 언제까지)도 있다. run 을 주면 그 실행 하나만 읽는다. ${VALUE_PREVIEW}자를 넘는 값은 앞부분과 전체 길이만 싣는다. 많아야 ${RUNS_LIMIT}개다.`,
    input: Schema.Struct({
        workflow: workflowRef,
        run: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1)).annotate({ description: "실행 번호(workflow_run 의 답). 비우면 최근 실행들" })),
        limit: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: RUNS_LIMIT })).annotate({ description: `읽을 실행의 수. 비우면 5, 많아야 ${RUNS_LIMIT}` })),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const project = await sessionProject(caller, config);
        if (project === undefined)
        {
            return fail(NO_PROJECT);
        }

        const workflow = await workflowIn(project, input.workflow, config);
        if (workflow === undefined)
        {
            return fail(NO_WORKFLOW);
        }

        const one = input.run === undefined ? undefined : await config.store.getWorkflowRun(config.tenantId, input.run);
        if (input.run !== undefined && one?.workflowId !== workflow.id)
        {
            return fail("그 실행을 찾지 못했어요. run 을 비우고 최근 실행부터 읽어 주세요.");
        }

        const runs = one === undefined ? await config.store.listWorkflowRuns(config.tenantId, workflow.id, input.limit ?? 5) : [one];
        const lines = await Promise.all(runs.map(async (run) =>
            runLine(run, await config.store.listWorkflowSteps(config.tenantId, run.id), run.status === "running" ? await config.store.listWorkflowWaits(config.tenantId, run.id) : [])));

        return ok({ workflow: workflowLine(workflow), runs: lines });
    },
});

const switchTool = (enabled: boolean): SystemTool => defineTool({
    name: enabled ? "workflow.resume" : "workflow.pause",
    // ux-writing: 모델이 읽는 도구 설명
    description: enabled
        ? "이 세션의 프로젝트의 꺼진 워크플로를 다시 켠다. 켜면 트리거와 workflow_run 이 새 실행을 열고 appEvent 구독을 다시 신청한다(신청하지 못한 것은 unsubscribed 로 알린다). 프로젝트를 만든 사람이 시작한 턴이나 사람이 시작하지 않은 턴에서만 한다."
        : "이 세션의 프로젝트의 워크플로를 끈다. 끄면 트리거와 workflow_run 이 새 실행을 열지 않고 appEvent 구독을 앱에서 뗀다. 이미 도는 실행은 멈추지 않고 그대로 끝까지 돈다. 프로젝트를 만든 사람이 시작한 턴이나 사람이 시작하지 않은 턴에서만 한다.",
    input: Schema.Struct({ workflow: workflowRef }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const gate = await writable(caller, config);
        if ("refusal" in gate)
        {
            return fail(gate.refusal);
        }

        const workflow = await workflowIn(gate.project, input.workflow, config);
        const switched = workflow === undefined ? undefined : await switchProjectWorkflow(gate.project.id, workflow.id, enabled, config);

        return switched === undefined ? fail(NO_WORKFLOW) : ok({ workflow: workflowLine(switched.workflow), ...unsubscribedLine(switched.unsubscribed) });
    },
});

export const workflowPause = switchTool(false);

export const workflowResume = switchTool(true);

export const WORKFLOW_TOOLS: ReadonlyArray<SystemTool> = [workflowCheck, workflowDeploy, workflowList, workflowGet, workflowRun, workflowRuns, workflowPause, workflowResume, ...WORKFLOW_WAIT_TOOLS, ...WORKFLOW_HOOK_TOOLS];
