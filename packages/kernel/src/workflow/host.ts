import { systemPrincipal } from "@os-playground/agents";
import { isJson, LIMITS, workflowToolGate, type Json, type Outcome, type WorkflowNode } from "@os-playground/workflows";

import { callAppTool, listApps, type AppFailure } from "../apps";
import { kernelFor, kernelEnv, type KernelConfig, type KernelEnv } from "../config";
import { BlockedDestinationError, createGuardedFetch, type FetchLike } from "../egress";

import type { WorkflowRun } from "./durable";
import type { WorkflowHost } from "./engine";

type NodeOf<K extends WorkflowNode["kind"]> = Extract<WorkflowNode, { kind: K }>;

/**
 * 워크플로의 노드를 실제로 하는 쪽(2026-11-26). 메모리 실행(`execute.ts`)과 durable 실행의 단계(`durable.ts` 의 `actWorkflowNode`)가 함께 쓴다.
 *
 * ⚠ **도구 노드는 실행 주체(프로젝트를 만든 사람)의 연결로 돈다.** 설정은 사람 없이 실행되는 길(`workflow`)이고 실행 주체만 그 사람으로 싣는다.
 * ⚠ **앱과 도구 권한은 노드마다 DB 에서 다시 읽는다.** 버전 줄의 `apps` 는 권한이 아니다. 올린 뒤에 실행 주체가 지운 앱은 다음 노드부터
 *    `app_removed` 로 거절하고, 조직이 막은 도구는 부르지 않는다. 「늘 묻기」는 묻지 않는다(`workflowToolGate`).
 * ⚠ **HTTP 노드는 관문(`createGuardedFetch`)을 지나고, 로컬에서도 사설 · 루프백 주소로 나가지 않는다.** 코드는 에이전트가 쓴 것이라 고용한 에이전트와
 *    같은 선을 긋는다. `KERNEL_OUTBOUND=any` 면 연다.
 * ⚠ 에이전트 노드와 기다리는 노드(승인 · 신호)는 아직 `unavailable` 이다. 답을 기다리는 노드는 다음 PR 에서 함께 짓는다. 잠들기는 이 프로세스에서 잔다.
 * ⚠ 노드의 결과는 코드가 받는 값이고 실행 기록에 남는다. 앱의 문구는 그대로 싣되 1MB(`LIMITS.callBytes`)를 넘으면 자른다고 알린다.
 */
export interface HostOptions
{
    /** HTTP 노드가 보내는 길. 시험이 바꾼다 */
    readonly fetch?: FetchLike;
}

const failure = (code: string, message: string): Outcome => ({ ok: false, error: { code, message } });

/** 실행 주체로 앱을 부르는 설정 */
export const runnerConfig = (run: Pick<WorkflowRun, "tenantId" | "runnerId">, env: KernelEnv = kernelEnv()): KernelConfig =>
    ({ ...kernelFor(run.tenantId, systemPrincipal("workflow"), env), runner: { kind: "person", userId: run.runnerId } });

/** 앱 호출이 막힌 까닭을 코드가 받는 오류로 옮긴다. 문구는 사람에게 옮길 할 일까지 적는다 */
const appFailure = (node: NodeOf<"tool">, reason: AppFailure): Outcome =>
{
    switch (reason)
    {
        case "missing-app":
            return failure("app_removed", `${node.app} 앱이 더는 없어요. 프로젝트를 만든 사람이 앱을 다시 추가한 뒤 실행해 주세요`);
        case "auth-required":
            return failure("auth_required", `${node.app} 앱이 아직 연결되지 않았어요. 프로젝트를 만든 사람이 앱을 연결한 뒤 다시 실행해 주세요`);
        case "insufficient-scope":
            return failure("insufficient_scope", `${node.app}.${node.tool} 을 부를 권한이 모자라요. 프로젝트를 만든 사람이 권한을 더 받은 뒤 다시 실행해 주세요`);
        case "not-found":
            return failure("not_found", `${node.app} 앱에 ${node.tool} 도구가 없어요. 도구 이름을 확인해 주세요`);
        case "invalid":
            return failure("invalid", `${node.app}.${node.tool} 에 넘긴 값이 맞지 않아요`);
        default:
            return failure("unreachable", `${node.app} 앱에 닿지 못했어요(${reason}). 잠시 뒤 다시 실행해 주세요`);
    }
};

/** 도구에 넘길 수 있는 값(객체)인가. 배열 · 글 · 수는 빈 객체로 넘긴다 */
const isRecord = (value: Json): value is { readonly [key: string]: Json } => typeof value === "object" && value !== null && !Array.isArray(value);

/** 결과가 너무 크면 앞부분만 남기고 잘랐다고 적는다 */
const clipped = (value: Json): Json =>
{
    const text = JSON.stringify(value);

    return Buffer.byteLength(text, "utf8") <= LIMITS.callBytes ? value : { truncated: true, preview: text.slice(0, LIMITS.callBytes / 4) };
};

interface ToolResult
{
    readonly isError?: unknown;
    readonly structuredContent?: unknown;
    readonly content?: unknown;
}

/** MCP 도구의 답에서 코드가 받을 값. 구조화한 값이 있으면 그것이고, 없으면 글 조각을 잇는다 */
const toolValue = (result: unknown): { readonly error: boolean; readonly value: Json } =>
{
    const answer: ToolResult = typeof result === "object" && result !== null ? result : {};
    const texts = Array.isArray(answer.content)
        ? answer.content.flatMap((part: unknown) => (typeof part === "object" && part !== null && "text" in part && typeof part.text === "string" ? [part.text] : []))
        : [];
    const value: Json = isJson(answer.structuredContent) ? answer.structuredContent : texts.join("\n");

    return { error: answer.isError === true, value: clipped(value) };
};

/** HTTP 답의 몸. JSON 이면 읽은 값이고 아니면 글이다 */
const bodyOf = async (response: Response): Promise<Json> =>
{
    const text = await response.text();
    const kind = response.headers.get("content-type") ?? "";

    if (kind.includes("json"))
    {
        try
        {
            const parsed: unknown = JSON.parse(text);

            return isJson(parsed) ? clipped(parsed) : clipped(text);
        }
        catch
        {
            return clipped(text);
        }
    }

    return clipped(text);
};

/** 실행 하나의 노드를 하는 쪽 */
export const workflowHost = (run: WorkflowRun, env: KernelEnv = kernelEnv(), options: HostOptions = {}): WorkflowHost =>
{
    const config = runnerConfig(run, env);
    const send = options.fetch ?? createGuardedFetch({ ...process.env, KERNEL_OUTBOUND: process.env.KERNEL_OUTBOUND === "any" ? "any" : "public" });

    return {
        gate: async (node) =>
        {
            const rows = await config.store.listToolPermissions(config.tenantId, node.app);

            return workflowToolGate(rows.filter((row) => row.tool === node.tool).map((row) => row.policy));
        },
        tool: async (node) =>
        {
            // ⚠ 올린 뒤에 실행 주체가 지운 앱이면 부르지 않는다. 버전의 앱 목록이 아니라 지금 추가한 앱을 본다
            if (!(await listApps(config)).some((app) => app.id === node.app))
            {
                return appFailure(node, "missing-app");
            }

            const input = isRecord(node.input) ? node.input : {};
            const called = await callAppTool(node.app, node.tool, input, {}, config, { caller: "workflow" });

            if (!called.ok)
            {
                return appFailure(node, called.reason);
            }

            const read = toolValue(called.value);

            return read.error ? failure("tool_error", typeof read.value === "string" && read.value !== "" ? read.value : `${node.app}.${node.tool} 이 실패했어요`) : { ok: true, value: read.value };
        },
        agent: async () => failure("unavailable", "에이전트에게 일을 맡기는 단계는 아직 실행할 수 없어요. 곧 열려요"),
        http: async (node) =>
        {
            try
            {
                const response = await send(node.url, {
                    method: node.method,
                    headers: node.method === "GET" ? node.headers : { "content-type": "application/json", ...node.headers },
                    ...(node.method === "GET" ? {} : { body: JSON.stringify(node.body) }),
                    signal: AbortSignal.timeout(30_000),
                });

                return { ok: true, value: { status: response.status, body: await bodyOf(response) } };
            }
            catch (error)
            {
                return error instanceof BlockedDestinationError
                    ? failure("refused", `${node.url} 은 내부 주소라 보내지 않았어요. 공개된 https 주소로 보내 주세요`)
                    : failure("unreachable", `${node.url} 에 닿지 못했어요. 주소를 확인하거나 잠시 뒤 다시 실행해 주세요`);
            }
        },
        approve: async () => ({ answer: undefined, waitedMs: 0 }),
        sleep: async (node) =>
        {
            const ms = node.kind === "sleep" ? node.ms : Math.max(0, Date.parse(node.at) - Date.now());

            await new Promise((resolve) => setTimeout(resolve, Math.min(ms, LIMITS.waitMs)));
        },
        wait: async () => ({ payload: undefined }),
    };
};
