import { Schema } from "effect";

import { hasWorkflowHookSecret, hookedWorkflowOf, workflowHookUrl, workflowSignalUrl } from "../workflow/triggers";

import { fail, ok } from "./channel";
import { defineTool, type SystemTool } from "./registry";
import { NO_PROJECT, NO_WORKFLOW, sessionProject, workflowIn, workflowRef } from "./workflow-gate";

/**
 * 워크플로의 웹훅 주소와 신호를 넣는 주소를 알려 주는 도구(2026-11-27). 웹훅 주소는 코드에 `webhook()` 을 둔 워크플로만 있고, 신호 주소는 어느 워크플로에나 있다.
 *
 * ⚠ **비밀은 돌려주지 않는다**(보안 점검 2026-11-27). 도구의 결과는 세션 기록에 남고 모델이 채널의 답글로 옮겨, 그 채널을 보는 조직원이 모두 읽는다.
 *    비밀은 프로젝트를 만든 사람이 창의 창구(`POST /api/projects/[id]/workflows/[workflowId]/hook-secret`)에서만 꺼낸다. 도구는 비밀이 있는지만 알린다.
 * ⚠ 주소만으로는 실행하지 못하므로(서명이 필요하다) 세션이 선 프로젝트의 어느 턴에서나 읽는다.
 */
export const workflowWebhook = defineTool({
    name: "workflow.webhook",
    // ux-writing: 모델이 읽는 도구 설명
    description: "이 세션의 프로젝트의 워크플로 하나의 웹훅 주소(url)와 신호 주소(signalUrl)를 돌려준다. url 은 지금 버전의 triggers 에 webhook() 이 있을 때만 있고, 보내는 쪽이 이 주소에 POST 하면 본문이 새 실행의 input.body 로 들어간다(JSON 이면 읽은 값, 아니면 글). signalUrl 은 {runId} · {name} 을 채워 POST 하면 그 실행 하나의 ctx.waitFor(name, { external: true }) 자리에 본문이 값으로 들어간다(external 이 없는 자리에는 들어가지 않는다). 둘 다 Standard Webhooks 서명(webhook-id · webhook-timestamp · webhook-signature 머리말)을 같은 비밀로 한다. 서명 비밀은 이 도구가 주지 않는다. 프로젝트를 만든 사람이 워크플로 화면에서 직접 보거나 바꾼다고 안내한다. secretReady 는 비밀이 이미 만들어졌는지다.",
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

        const hooked = await hookedWorkflowOf(workflow.id, config) !== undefined;

        return ok({
            workflow: workflow.name,
            ...(hooked ? { url: workflowHookUrl(workflow.id) } : {}),
            signalUrl: workflowSignalUrl(workflow.id),
            secretReady: await hasWorkflowHookSecret(workflow.id, config),
        });
    },
});

export const WORKFLOW_HOOK_TOOLS: ReadonlyArray<SystemTool> = [workflowWebhook];
