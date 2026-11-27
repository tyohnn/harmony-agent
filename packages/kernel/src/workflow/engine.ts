import {
    approvalOutcome,
    LIMITS,
    type ApprovalResult,
    type Json,
    type Outcome,
    type Step,
    type ToolGate,
    type WorkflowNode,
} from "@os-playground/workflows";

import { tick, type Limits, type RunError } from "./interpreter";

type NodeOf<K extends WorkflowNode["kind"]> = Extract<WorkflowNode, { kind: K }>;

/** 바로 끝나는 노드(앱 · HTTP). durable 실행에서는 Workflow SDK 의 단계 하나가 이것 하나를 실행한다 */
export type ActNode = NodeOf<"tool"> | NodeOf<"http">;

/**
 * 기다리는 노드(승인 · 잠들기 · 신호 · 에이전트). durable 실행에서는 Workflow SDK 의 `sleep` 과 훅이 기다린다.
 * 에이전트 노드는 스레드를 열어 일을 맡기고 그 턴이 끝나기를 기다린다(2026-11-27, `agent-node.ts`). 턴은 단계 하나보다 길 수 있다
 */
export type WaitNode = NodeOf<"approve"> | NodeOf<"sleep"> | NodeOf<"sleep_until"> | NodeOf<"wait"> | NodeOf<"agent">;

/** 사람에게 물은 승인의 지금. 답이 없으면 `answer` 는 undefined 이고, 그때는 7일을 기다린 뒤에 돌려준다 */
export interface ApprovalWait
{
    readonly answer: boolean | undefined;
    readonly waitedMs: number;
}

/** 이름 붙인 신호를 기다린 끝. 시간이 다 되면 `payload` 가 없다 */
export interface SignalWait
{
    readonly payload: Json | undefined;
}

/**
 * 워크플로가 밖과 닿는 일을 실제로 하는 쪽. 커널이 실행 주체의 연결 · 조직의 도구 권한 · 에이전트로 채운다.
 * ⚠ 메모리 실행(`runWorkflow`)은 이것을 그대로 부르고, durable 실행은 바로 끝나는 셋만 단계 안에서 부르고 기다리는 노드는 Workflow SDK 로 기다린다.
 */
export interface WorkflowHost
{
    /** 도구 하나의 판정. 조직의 도구 권한을 도메인의 `workflowToolGate` 로 접어 돌려준다 */
    gate(node: NodeOf<"tool">): Promise<ToolGate>;
    tool(node: NodeOf<"tool">): Promise<Outcome>;
    /** `index` 는 기록에서 이 노드의 자리다. 맡긴 일의 기다림이 그 자리로 열린다 */
    agent(node: NodeOf<"agent">, index: number): Promise<Outcome>;
    /** ⚠ 커널의 `createGuardedFetch`(egress.ts)를 지나 보낸다. 내부 주소 · 사설망으로 가는 요청은 여기서 막는다 */
    http(node: NodeOf<"http">): Promise<Outcome>;
    /** `index` 는 기록에서 이 노드의 자리다. 기다림은 그 자리로 열리고 답한다 */
    approve(node: NodeOf<"approve">, index: number): Promise<ApprovalWait>;
    sleep(node: NodeOf<"sleep"> | NodeOf<"sleep_until">): Promise<void>;
    wait(node: NodeOf<"wait">, index: number): Promise<SignalWait>;
}

/** 바로 끝나는 노드를 실행하는 쪽. durable 실행의 단계는 이것만 쓴다 */
export type ActHost = Pick<WorkflowHost, "gate" | "tool" | "http">;

/** 실행 하나의 기록. 끝난 단계를 차례대로 더하기만 한다 */
export interface Journal
{
    read(): Promise<ReadonlyArray<Step>>;
    append(step: Step): Promise<void>;
}

export type RunResult = { readonly kind: "done"; readonly output: Json } | { readonly kind: "failed"; readonly error: RunError };

export interface RunOptions
{
    readonly source: string;
    readonly input: Json;
    /** 이 버전의 코드가 부른다고 올릴 때 읽은 앱. 실행 중의 도구 호출은 이 밖으로 나가지 못한다 */
    readonly apps: ReadonlyArray<string>;
    readonly journal: Journal;
    readonly host: WorkflowHost;
    readonly limits?: Limits;
    /** 실행 하나가 다시 돌리기에 쓰는 해석기 시간의 합. 없으면 `LIMITS.runCpuMs` 다 */
    readonly cpuMs?: number;
}

const failure = (code: string, message: string): Outcome => ({ ok: false, error: { code, message } });

export const isActNode = (node: WorkflowNode): node is ActNode => node.kind === "tool" || node.kind === "http";

/** 승인 노드가 코드에 돌려주는 값 */
export const approvalValue = (result: ApprovalResult): Outcome =>
    ({ ok: true, value: result.approved ? { approved: true } : { approved: false, reason: result.reason } });

/** 신호 기다리기가 코드에 돌려주는 값. 시간이 다 되면 `{ received: false }` 이고 코드가 다음 길을 고른다 */
export const signalValue = (wait: SignalWait): Outcome =>
    ({ ok: true, value: wait.payload === undefined ? { received: false } : { received: true, payload: wait.payload } });

/**
 * 바로 끝나는 노드 하나를 실행한다.
 * ⚠ 올릴 때 읽지 않은 앱의 도구는 실행하지 않는다(`app_not_declared`). 해석기 안에서 앱 이름을 숨겨 부르는 길이 있어도 여기서 막힌다.
 * ⚠ 끄기 도구는 실행하지 않고 `refused` 를 돌려준다. 늘 묻기는 묻지 않는다(2026-11-26).
 */
export const actNode = async (node: ActNode, apps: ReadonlyArray<string>, host: ActHost): Promise<Outcome> =>
{
    switch (node.kind)
    {
        case "tool":
        {
            if (!apps.includes(node.app))
            {
                return failure("app_not_declared", `이 버전에 없는 ${node.app} 앱을 쓰려 했어요. 코드에 ctx.tools.${node.app} 으로 이름을 그대로 적고 다시 올려 주세요`);
            }

            return await host.gate(node) === "refuse" ? failure("refused", `${node.app}.${node.tool} 은 조직에서 쓰지 않도록 막은 도구예요. 다른 도구를 쓰거나 조직 관리자에게 풀어 달라고 요청해 주세요`) : host.tool(node);
        }
        case "http":
            return host.http(node);
    }
};

const waitNode = async (node: WaitNode, index: number, host: WorkflowHost): Promise<Outcome> =>
{
    switch (node.kind)
    {
        case "approve":
        {
            const wait = await host.approve(node, index);
            const result = approvalOutcome(wait.answer, wait.waitedMs);
            if (result === undefined)
            {
                return failure("unavailable", "승인을 기다리다 멈췄어요. 다시 실행해 주세요");
            }

            return approvalValue(result);
        }
        case "sleep":
        case "sleep_until":
            await host.sleep(node);

            return { ok: true, value: null };
        case "wait":
            return signalValue(await host.wait(node, index));
        case "agent":
            return host.agent(node, index);
    }
};

/**
 * 실행 하나를 메모리에서 끝까지 몬다. 창이 Workflow SDK 를 넣지 않았을 때(로컬 · 시험)의 길이다.
 * 기록을 읽어 코드를 다시 돌리고, 새 노드를 실행해 기록에 더하기를 끝날 때까지 되풀이한다. 한 번에 낸 새 노드들은 함께 실행하고 낸 차례대로 기록한다.
 * ⚠ 다시 돌리기에 쓴 해석기 시간을 모아 60초(`LIMITS.runCpuMs`)를 넘으면 닫는다. 한 번 돌리기의 2초 한도만으로는 1,000번 다시 돌리는 실행이 서버를 오래 붙잡는다.
 */
export const runWorkflow = async (options: RunOptions): Promise<RunResult> =>
{
    const budget = options.cpuMs ?? LIMITS.runCpuMs;
    let spent = 0;
    for (;;)
    {
        if (spent > budget)
        {
            return { kind: "failed", error: { code: "cpu", message: `코드 계산에 모두 ${budget / 1000}초 넘게 걸려 멈췄어요. 단계를 줄이거나 일을 나눠 따로 실행해 주세요` } };
        }

        const journal = await options.journal.read();
        const started = performance.now();
        const result = await tick(options.source, options.input, journal, options.limits);
        spent += performance.now() - started;
        if (result.kind !== "nodes")
        {
            return result;
        }

        const outcomes = await Promise.all(result.nodes.map((node, offset) => isActNode(node) ? actNode(node, options.apps, options.host) : waitNode(node, journal.length + offset, options.host)));
        for (const [index, node] of result.nodes.entries())
        {
            const outcome = outcomes[index];
            if (outcome !== undefined)
            {
                await options.journal.append({ node, outcome });
            }
        }
    }
};

/** 메모리에 두는 기록. 시험과 로컬 실행에 쓴다 */
export const memoryJournal = (initial: ReadonlyArray<Step> = []): Journal & { readonly steps: ReadonlyArray<Step> } =>
{
    const steps: Array<Step> = [...initial];

    return {
        steps,
        read: async () => [...steps],
        append: async (step) =>
        {
            steps.push(step);
        },
    };
};
