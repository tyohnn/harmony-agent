import { skillIssue } from "@os-playground/agents";
import { FORBIDDEN_GLOBALS, inspectCode, type Json, type WorkflowNode } from "@os-playground/workflows";
import { describe, expect, it } from "vitest";

import { memoryJournal, runWorkflow } from "./engine";
import { describeWorkflow } from "./interpreter";
import { WORKFLOW_SKILL_EXAMPLES, WORKFLOW_SKILL_MD, WORKFLOW_SKILL_NAME, WORKFLOW_SKILL_NODES, WORKFLOW_SKILL_RULES } from "./skill";
import { fakeHost } from "./testing";

/** 노드의 종류마다 코드가 부르는 이름. 노드를 더하면 이 표가 타입으로 막혀 스킬의 글도 함께 고치게 된다 */
const CALL_OF: Readonly<Record<WorkflowNode["kind"], string>> = {
    tool: "ctx.tools.",
    agent: "ctx.agent(",
    http: "ctx.http(",
    approve: "ctx.approve(",
    sleep: "ctx.sleep(",
    sleep_until: "ctx.sleepUntil(",
    wait: "ctx.waitFor(",
};

const skeleton = (): string => /```ts\n([\s\S]*?)```/.exec(WORKFLOW_SKILL_MD)?.[1] ?? "";

/** 예시가 부르는 앱의 도구마다 그럴듯한 답 */
const exampleHost = () => fakeHost({
    tools: {
        "erp.listInvoices": () => ({ ok: true, value: [{ id: "inv-1" }] }),
        "crm.listCustomers": () => ({ ok: true, value: [{ id: "c-1" }, { id: "c-2" }] }),
    },
    // 에이전트 노드는 마지막 답의 글과 스레드를 돌려준다(`agent-node.ts`)
    agent: (name) => ({ ok: true, value: { text: name === "회계 검토" ? "없음" : "요약", thread: "m-1" } }),
});

describe("기본 스킬 workflow", () =>
{
    it("스킬의 머리는 이름 workflow 와 설명을 적어 SKILL.md 모양을 지난다", () =>
    {
        expect(skillIssue(WORKFLOW_SKILL_NAME, WORKFLOW_SKILL_MD)).toBeUndefined();
    });

    it("노드 표는 ctx 의 노드 모두와 노드를 묶는 ctx.each · ctx.parallel 의 쓰는 법을 적는다", () =>
    {
        for (const call of [...Object.values(CALL_OF), "ctx.each(", "ctx.parallel("])
        {
            expect(WORKFLOW_SKILL_NODES).toContain(call);
        }
    });

    it("쓸 수 없는 이름은 검사가 막는 것 모두를 대신 쓸 길과 함께 적는다", () =>
    {
        for (const name of [...FORBIDDEN_GLOBALS, "Math.random"])
        {
            expect(WORKFLOW_SKILL_RULES).toContain(`\`${name}\``);
        }
    });

    it("SKILL.md 의 뼈대와 예시는 모두 올리기 전의 검사와 정의 읽기를 지난다", async () =>
    {
        for (const source of [skeleton(), ...Object.values(WORKFLOW_SKILL_EXAMPLES)])
        {
            expect(inspectCode(source)).toMatchObject({ ok: true });
            expect(await describeWorkflow(source)).toHaveProperty("definition");
        }
    });

    it("예시는 가짜 앱으로 끝까지 돌아 결과를 돌려준다", async () =>
    {
        const inputs: Readonly<Record<string, Json>> = {
            "examples/webhook-to-slack.ts": { trigger: "webhook", body: { id: "o-1", amount: 2000000 } },
            "examples/follow-up.ts": { to: "a@example.com", body: "견적" },
        };

        for (const [path, source] of Object.entries(WORKFLOW_SKILL_EXAMPLES))
        {
            const inspected = inspectCode(source);
            const apps = inspected.ok ? inspected.apps : [];
            const result = await runWorkflow({ source, input: inputs[path] ?? {}, apps, journal: memoryJournal(), host: exampleHost() });

            expect({ path, kind: result.kind }).toEqual({ path, kind: "done" });
        }
    });
});
