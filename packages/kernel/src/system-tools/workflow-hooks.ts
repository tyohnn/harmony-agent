import { Schema } from "effect";

import { hasWorkflowHookSecret, hookedWorkflowOf, workflowHookUrl } from "../workflow/triggers";

import { fail, ok } from "./channel";
import { defineTool, type SystemTool } from "./registry";
import { NO_PROJECT, NO_WORKFLOW, sessionProject, workflowIn, workflowRef } from "./workflow-gate";

/**
 * 워크플로의 웹훅 주소를 알려 주는 도구(2026-11-27). 코드에 `webhook()` 을 둔 워크플로만 주소가 있다.
 *
 * ⚠ **비밀은 돌려주지 않는다**(보안 점검 2026-11-27). 도구의 결과는 세션 기록에 남고 모델이 채널의 답글로 옮겨, 그 채널을 보는 조직원이 모두 읽는다.
 *    비밀은 프로젝트를 만든 사람이 창의 창구(`POST /api/projects/[id]/workflows/[workflowId]/hook-secret`)에서만 꺼낸다. 도구는 비밀이 있는지만 알린다.
 * ⚠ 주소만으로는 실행하지 못하므로(서명이 필요하다) 세션이 선 프로젝트의 어느 턴에서나 읽는다.
 */
const NO_HOOK = "그 워크플로의 지금 버전에는 webhook() 이 없어요. triggers 에 webhook() 을 더해 다시 올린 뒤 불러 주세요.";

export const workflowWebhook = defineTool({
    name: "workflow.webhook",
    // ux-writing: 모델이 읽는 도구 설명
    description: "이 세션의 프로젝트의 워크플로 하나의 웹훅 주소를 돌려준다. 지금 버전의 triggers 에 webhook() 이 있어야 한다. 보내는 쪽은 Standard Webhooks 서명(webhook-id · webhook-timestamp · webhook-signature 머리말)으로 이 주소에 POST 하고, 본문은 실행의 input.body 로 들어간다(JSON 이면 읽은 값, 아니면 글). 서명 비밀은 이 도구가 주지 않는다. 프로젝트를 만든 사람이 워크플로 화면에서 직접 보거나 바꾼다고 안내한다. secretReady 는 비밀이 이미 만들어졌는지다.",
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
        if (workflow === undefined)
        {
            return fail(NO_WORKFLOW);
        }

        if (await hookedWorkflowOf(workflow.id, config) === undefined)
        {
            return fail(NO_HOOK);
        }

        return ok({ workflow: workflow.name, url: workflowHookUrl(workflow.id), secretReady: await hasWorkflowHookSecret(workflow.id, config) });
    },
});

export const WORKFLOW_HOOK_TOOLS: ReadonlyArray<SystemTool> = [workflowWebhook];
