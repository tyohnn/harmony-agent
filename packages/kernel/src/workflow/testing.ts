import type { Outcome, ToolGate, WorkflowNode } from "@os-playground/workflows";

import type { ApprovalWait, SignalWait, WorkflowHost } from "./engine";

const DAY = 24 * 60 * 60 * 1000;

/** 시험이 쓰는 host. 부른 차례를 모두 적고, 도구 · 에이전트 · HTTP · 승인 · 신호의 답을 미리 정해 둔다 */
export const fakeHost = (options: {
    readonly tools?: Readonly<Record<string, (input: unknown) => Outcome>>;
    readonly gates?: Readonly<Record<string, ToolGate>>;
    readonly approvals?: ReadonlyArray<boolean | undefined>;
    readonly signals?: Readonly<Record<string, SignalWait["payload"]>>;
    readonly agent?: (name: string, input: unknown) => Outcome;
} = {}): WorkflowHost & { readonly calls: Array<string> } =>
{
    const calls: Array<string> = [];
    const approvals = [...(options.approvals ?? [])];

    return {
        calls,
        gate: async (node) => options.gates?.[`${node.app}.${node.tool}`] ?? "run",
        tool: async (node) =>
        {
            calls.push(`tool:${node.app}.${node.tool}`);
            const answer = options.tools?.[`${node.app}.${node.tool}`];

            return answer === undefined ? { ok: true, value: null } : answer(node.input);
        },
        agent: async (node) =>
        {
            calls.push(`agent:${node.agent}`);

            return options.agent === undefined ? { ok: true, value: null } : options.agent(node.agent, node.input);
        },
        http: async (node) =>
        {
            calls.push(`http:${node.method} ${node.url}`);

            return { ok: true, value: { status: 200, body: null } };
        },
        approve: async (node): Promise<ApprovalWait> =>
        {
            calls.push(`approve:${node.title}`);
            const answer = approvals.shift();

            return { answer, waitedMs: answer === undefined ? 7 * DAY : 60_000 };
        },
        sleep: async (node: Extract<WorkflowNode, { kind: "sleep" | "sleep_until" }>) =>
        {
            calls.push(node.kind === "sleep" ? `sleep:${node.ms}` : `sleepUntil:${node.at}`);
        },
        wait: async (node) =>
        {
            calls.push(`wait:${node.signal}`);

            return { payload: options.signals?.[node.signal] };
        },
    };
};

export const workflow = (body: string, head: string = ""): string => `import { defineWorkflow, schedule } from "@harmony/workflow";
${head}
export default defineWorkflow({
    name: "본보기",
    triggers: [schedule("0 9 1 * *", "Asia/Seoul")],
    async run(ctx)
    {
${body}
    },
});
`;
