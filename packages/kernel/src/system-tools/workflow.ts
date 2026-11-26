import { inspectCode, LIMITS } from "@os-playground/workflows";
import { Schema } from "effect";

import { describeWorkflow } from "../workflow/interpreter";

import { fail, ok } from "./channel";
import { defineTool, type SystemTool } from "./registry";

/**
 * 워크플로의 시스템 도구(2026-11-26). 에이전트는 기본 스킬 `harmony:workflow` 를 따라 코드를 쓰고 이 도구들로 검사하고 올린다.
 *
 * ⚠ 지금은 검사(`workflow.check`)뿐이다. 올리기 · 목록 · 실행 · 실행 기록은 워크플로 · 버전 · 실행의 표가 서면 이 파일에 더한다. 워크플로는 프로젝트에 둔다(2026-11-26, 사람의 결정).
 * ⚠ 검사는 올릴 때의 검사와 같은 길이다. 코드를 실행하지 않고, `run` 은 부르지 않으며, 바깥에 닿지 않는다.
 */
const issueLine = (issue: { readonly code: string; readonly message: string; readonly line?: number }): string =>
    `${issue.line === undefined ? "" : `${issue.line}번째 줄: `}${issue.message} (${issue.code})`;

export const workflowCheck = defineTool({
    name: "workflow.check",
    description: "워크플로 코드를 올리기 전에 검사한다. source 는 \"@harmony/workflow\" 의 defineWorkflow 를 export default 하는 코드 전체다. 통과하면 이름 · 트리거 · 코드가 부르는 앱(ctx.tools.<앱>)을 돌려준다. 금지된 이름(fetch · Date · Math.random 등) · 다른 모듈의 import · 숨긴 앱 이름 · 64KB 초과 · 문법 오류 · defineWorkflow 모양이 아니면 줄 번호와 고칠 길을 담아 실패한다. 코드를 실행하지 않는다. 쓰는 법은 기본 스킬 harmony:workflow 에 있다.",
    input: Schema.Struct({
        source: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(LIMITS.codeBytes + 1)).annotate({ description: "워크플로 코드 전체(TypeScript 나 JavaScript)" }),
    }),
    access: "deployment",
    readOnly: true,
    run: async (input) =>
    {
        const inspected = inspectCode(input.source);
        if (!inspected.ok)
        {
            return fail(`검사를 지나지 못했어요. 고친 뒤 다시 검사해 주세요.\n${inspected.issues.map(issueLine).join("\n")}`);
        }

        const described = await describeWorkflow(input.source);
        if ("error" in described)
        {
            return fail(`코드를 읽지 못했어요. 고친 뒤 다시 검사해 주세요.\n${issueLine(described.error)}`);
        }

        return ok({ name: described.definition.name, triggers: described.definition.triggers, apps: inspected.apps });
    },
});

export const WORKFLOW_TOOLS: ReadonlyArray<SystemTool> = [workflowCheck];
