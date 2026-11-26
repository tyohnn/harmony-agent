import type { Json, Outcome, Step, WorkflowNode } from "@os-playground/workflows";

import { actNode, type ActHost, type ActNode } from "./engine";
import { tick, type TickResult } from "./interpreter";

/**
 * 워크플로 실행 하나를 Workflow SDK 로 넘길 때 싣는 값(2026-11-26). 창의 워크플로(`apps/shell/src/workflows/workflow-run.ts`)가 받아 단계마다 커널에 다시 넘긴다.
 *
 * ⚠ **실어 보내는 값은 모두 직렬화된다.** 함수 · 설정을 싣지 않고 조직 · 실행 · 실행 주체 · 코드만 실어, 단계가 제 인스턴스에서 설정을 다시 세운다.
 * ⚠ 실행 주체는 그 워크플로가 놓인 프로젝트를 만든 사람이다(2026-11-26). 도구 노드는 그 사람의 연결로 돈다(`host.ts`).
 */
export interface WorkflowRun
{
    readonly tenantId: string;
    readonly runId: string;
    readonly runnerId: string;
    readonly source: string;
    readonly input: Json;
    /** 올릴 때 코드에서 읽은 앱. 도구 노드는 이 밖으로 나가지 못한다. 권한은 아니고, 단계마다 실행 주체의 지금 앱을 다시 본다 */
    readonly apps: ReadonlyArray<string>;
}

/** 한 번 돌리기의 결과와 그 돌리기에 쓴 해석기 시간. 워크플로의 몸은 시계를 읽지 못해 단계가 재어 돌려준다 */
export type DurableTick = TickResult & { readonly cpuMs: number };

/**
 * 기다리는 노드의 훅 토큰. 노드의 종류(`approve` · 신호 이름)를 실어 승인 자리에 신호를 넣지 못하게 한다.
 * ⚠ 토큰은 권한이 아니다. 답을 넘기는 창구는 그 실행의 승인자인지, 그 신호를 넘길 수 있는 쪽인지 먼저 판정한다.
 */
export const workflowToken = (runId: string, index: number, kind: string): string => `workflow:${runId}:${index}:${kind}`;

/** 실행의 바로 끝나는 노드를 실행할 쪽을 짓는다. 창이 뜰 때 커널의 앱 · HTTP · 에이전트로 채운 것을 넣는다 */
export type ActHostFactory = (run: WorkflowRun) => Promise<ActHost>;

const holder = globalThis as typeof globalThis & { osPlaygroundWorkflowHost?: ActHostFactory };

export const installWorkflowHost = (factory: ActHostFactory | undefined): void =>
{
    holder.osPlaygroundWorkflowHost = factory;
};

/** 다시 돌리기 한 번. 기록은 워크플로가 들고 있다가 단계마다 넘긴다 */
export const tickWorkflowRun = async (run: WorkflowRun, journal: ReadonlyArray<Step>): Promise<DurableTick> =>
{
    const started = performance.now();
    const result = await tick(run.source, run.input, journal);

    return { ...result, cpuMs: performance.now() - started };
};

/**
 * 바로 끝나는 노드 하나를 실행한다. 단계 하나가 이것 하나를 부른다.
 * ⚠ 실행할 쪽을 넣지 않은 서버에서는 실행하지 않고 `unavailable` 을 기록한다. 노드를 건너뛴 채 성공으로 적지 않는다.
 */
export const actWorkflowNode = async (run: WorkflowRun, node: ActNode): Promise<Outcome> =>
{
    const factory = holder.osPlaygroundWorkflowHost;
    if (factory === undefined)
    {
        return { ok: false, error: { code: "unavailable", message: "아직 이 단계를 실행할 수 없어요. 잠시 뒤 다시 실행해 주세요" } };
    }

    return actNode(node, run.apps, await factory(run));
};

export type { ActNode, WorkflowNode };
