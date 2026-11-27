import { isProjectMaker } from "@os-playground/agents";
import { isJson } from "@os-playground/workflows";
import { Schema } from "effect";

import { answerWorkflowApproval, signalWorkflowRun, type WaitAnswer } from "../workflow/waits";

import { fail, ok } from "./channel";
import { defineTool, type SystemTool, type ToolOutcome } from "./registry";
import { directSpeakerOf } from "./starter";
import { NO_PROJECT, NO_WORKFLOW, runOf, sessionProject, workflowIn, workflowRef, writable } from "./workflow-gate";

/**
 * 기다리는 워크플로 실행에 답을 넣는 도구(2026-11-26).
 *
 * - `workflow.approve`: `ctx.approve()` 에서 기다리는 실행에 승인이나 거절을 넣는다. 사람이 받은편지함의 알림을 보고 프로젝트에서 말하면, 에이전트가 이 도구로 옮긴다.
 * - `workflow.signal`: `ctx.waitFor(이름)` 에서 기다리는 실행에 그 이름의 신호와 값을 넣는다.
 *
 * ⚠ **승인은 프로젝트를 만든 사람이 직접 말한 턴에서만 한다.** 사람이 없는 턴(스케줄 · 웹훅)도, 코디네이터가 그 사람 대신 맡긴 스레드의 턴(`relay`)도
 *    거절한다(보안 리뷰 2026-11-26). 승인은 사람의 판단이라 에이전트가 혼자 넣지 못한다.
 * ⚠ 신호는 다른 쓰는 도구처럼 만든 사람이 시작한 턴이나 사람이 없는 턴에서 한다. 신호는 바깥에서 온 일을 옮기는 것이라 사람이 없는 턴이 넣는다.
 * ⚠ 이미 답한 자리 · 끝난 실행 · 없는 자리에 넣으면 거절하고 실행을 바꾸지 않는다.
 */
const NO_RUN = "그 실행을 찾지 못했어요. workflow_runs 로 실행 번호를 확인해 주세요.";

const APPROVER_ONLY = "승인은 이 프로젝트를 만든 사람이 직접 말해야 할 수 있어요. 그 사람에게 승인할지 물어봐 주세요.";

const runRef = Schema.String.check(Schema.isMinLength(1)).annotate({ description: "실행 번호(workflow_runs 의 답)" });

const refusalOf = (answer: Exclude<WaitAnswer, { readonly kind: "ok" }>, what: "approve" | "signal"): ToolOutcome =>
{
    switch (answer.kind)
    {
        case "missing":
            return fail(what === "approve"
                ? "그 실행에는 기다리는 승인이 없어요. workflow_runs 의 waiting 에서 기다리는 승인을 확인해 주세요."
                : "그 실행은 그 이름의 신호를 기다리지 않아요. workflow_runs 의 waiting 에서 기다리는 신호의 이름을 확인해 주세요.");
        case "ended":
            return fail(`이미 끝난 실행이라 ${what === "approve" ? "답을" : "신호를"} 넣지 못했어요.`);
        case "closed":
            return fail("그 승인은 이미 답을 받았거나 기한이 지났어요. 바꾸지 않았어요.");
        case "ambiguous":
            return fail(`기다리는 승인이 여럿이에요. 이 가운데 하나를 골라 주세요: ${answer.waits.map((wait) => `「${wait.name}」(index ${wait.index})`).join(", ")}`);
    }
};

export const workflowApprove = defineTool({
    name: "workflow.approve",
    // ux-writing: 모델이 읽는 도구 설명
    description: "이 세션의 프로젝트의 워크플로 실행이 ctx.approve() 에서 기다리는 승인에 답한다. approve 가 true 면 승인, false 면 거절이고, 코드는 { approved } 를 받아 이어 간다. 그 실행에 기다리는 승인이 하나면 index 를 비우고, 여럿이면 workflow_runs 의 waiting 에서 index 를 고른다. 이 프로젝트를 만든 사람이 직접 말한 턴에서, 그 사람이 승인하거나 거절한다고 말했을 때만 부른다. 사람이 없는 턴이나 다른 조직원의 턴에서는 거절한다. 이미 답한 승인 · 끝난 실행에는 넣지 않는다.",
    input: Schema.Struct({
        workflow: workflowRef,
        run: runRef,
        index: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "기다리는 승인의 자리(workflow_runs 의 waiting.index). 하나뿐이면 비운다" })),
        approve: Schema.Boolean.annotate({ description: "승인이면 true, 거절이면 false" }),
    }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        const project = await sessionProject(caller, config);
        if (project === undefined)
        {
            return fail(NO_PROJECT);
        }

        const starter = await directSpeakerOf(caller, config);
        if (starter === undefined || !isProjectMaker(project, starter))
        {
            return fail(APPROVER_ONLY);
        }

        const workflow = await workflowIn(project, input.workflow, config);
        if (workflow === undefined)
        {
            return fail(NO_WORKFLOW);
        }

        if (await runOf(workflow, input.run, config) === undefined)
        {
            return fail(NO_RUN);
        }

        const answer = await answerWorkflowApproval(input.run, { ...(input.index === undefined ? {} : { index: input.index }), approved: input.approve, by: starter }, config);

        return answer.kind === "ok" ? ok({ run: input.run, index: answer.wait.index, title: answer.wait.name, approved: input.approve }) : refusalOf(answer, "approve");
    },
});

export const workflowSignal = defineTool({
    name: "workflow.signal",
    // ux-writing: 모델이 읽는 도구 설명
    description: "이 세션의 프로젝트의 워크플로 실행이 ctx.waitFor(이름) 에서 기다리는 신호를 넣는다. signal 은 코드가 기다리는 이름 그대로이고, payload 는 코드가 받는 값(JSON)이며 비우면 null 이다. 그 이름으로 기다리는 가장 앞의 자리 하나에만 들어간다. 기다리는 자리가 없거나 승인 자리면 넣지 않는다. 프로젝트를 만든 사람이 시작한 턴이나 사람이 시작하지 않은 턴에서만 한다.",
    input: Schema.Struct({
        workflow: workflowRef,
        run: runRef,
        signal: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)).annotate({ description: "신호의 이름(코드의 ctx.waitFor 첫 인자)" }),
        payload: Schema.optionalKey(Schema.Unknown.annotate({ description: "코드가 받는 값(JSON). 비우면 null" })),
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

        const payload = input.payload ?? null;
        if (!isJson(payload))
        {
            return fail("신호에 담을 값은 JSON 으로 적을 수 있어야 해요.");
        }

        const workflow = await workflowIn(gate.project, input.workflow, config);
        if (workflow === undefined)
        {
            return fail(NO_WORKFLOW);
        }

        if (await runOf(workflow, input.run, config) === undefined)
        {
            return fail(NO_RUN);
        }

        const answer = await signalWorkflowRun(input.run, input.signal, payload, config);

        return answer.kind === "ok" ? ok({ run: input.run, index: answer.wait.index, signal: input.signal }) : refusalOf(answer, "signal");
    },
});

export const WORKFLOW_WAIT_TOOLS: ReadonlyArray<SystemTool> = [workflowApprove, workflowSignal];
