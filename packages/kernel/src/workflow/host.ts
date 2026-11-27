import { hostAllowed, systemPrincipal, type EnvironmentSpec, type Networking } from "@os-playground/agents";
import { isJson, LIMITS, workflowToolGate, type Json, type Outcome, type WorkflowNode } from "@os-playground/workflows";

import { callAppTool, listApps, type AppFailure } from "../apps";
import { kernelFor, kernelEnv, type KernelConfig, type KernelEnv } from "../config";
import { BlockedDestinationError, createGuardedFetch, type FetchLike } from "../egress";
import { deploymentSpec, NO_CREDENTIALS } from "../session-spec";

import { awaitAgentNode } from "./agent-node";
import type { WorkflowRun } from "./durable";
import type { WorkflowHost } from "./engine";
import { awaitWorkflowWait, type WaitTimer } from "./waits";

type NodeOf<K extends WorkflowNode["kind"]> = Extract<WorkflowNode, { kind: K }>;

/**
 * 워크플로의 노드를 실제로 하는 쪽(2026-11-26). 메모리 실행(`execute.ts`)과 durable 실행의 단계(`durable.ts` 의 `actWorkflowNode`)가 함께 쓴다.
 *
 * ⚠ **도구 노드는 실행 주체(프로젝트를 만든 사람)의 연결로 돈다.** 설정은 사람 없이 실행되는 길(`workflow`)이고 실행 주체만 그 사람으로 싣는다.
 * ⚠ **실행은 그 프로젝트의 코디네이터가 도는 환경을 따른다**(`runSpec`). 환경의 「앱 자격 증명」에 없는 앱은 연결하지 않은 것으로 부르고,
 *    네트워크 허용 목록 밖의 주소로는 HTTP 를 보내지 않는다. 환경을 읽지 못하면 어느 토큰도 싣지 않고 HTTP 도 보내지 않는다.
 *    durable 단계는 노드마다 host 를 새로 지어 환경도 노드마다 읽는다.
 * ⚠ 워크플로는 모델이 보는 도구만 부른다(`callAppTool` 의 `caller: "workflow"`). 화면에서만 부르는 도구는 `forbidden` 이다.
 * ⚠ **앱과 도구 권한은 노드마다 DB 에서 다시 읽는다.** 버전 줄의 `apps` 는 권한이 아니다. 올린 뒤에 실행 주체가 지운 앱은 다음 노드부터
 *    `app_removed` 로 거절하고, 조직이 막은 도구는 부르지 않는다. 「늘 묻기」는 묻지 않는다(`workflowToolGate`).
 * ⚠ **HTTP 노드는 관문(`createGuardedFetch`)을 지나고, 로컬에서도 사설 · 루프백 주소로 나가지 않는다.** 코드는 에이전트가 쓴 것이라 고용한 에이전트와
 *    같은 선을 긋는다. `KERNEL_OUTBOUND=any` 면 연다.
 * ⚠ 승인 · 신호 · 에이전트는 DB 에 기다림을 열고 이 프로세스에서 답이나 기한을 기다린다(`waits.ts`). 에이전트는 그 에이전트의 스레드를 열어 맡기고
 *    그 턴이 끝나기를 기다린다(`agent-node.ts`). 잠들기도 이 프로세스에서 잔다.
 * ⚠ 노드의 결과는 코드가 받는 값이고 실행 기록에 남는다. 앱의 문구는 그대로 싣되 1MB(`LIMITS.callBytes`)를 넘으면 자른다고 알린다.
 *    HTTP 답은 1MB 를 넘는 순간 그만 읽는다.
 */
export interface HostOptions
{
    /** HTTP 노드가 보내는 길. 시험이 바꾼다 */
    readonly fetch?: FetchLike;
    /** 승인 · 신호 · 에이전트의 기한을 재는 길. 시험이 바꾼다 */
    readonly timer?: WaitTimer;
}

const failure = (code: string, message: string): Outcome => ({ ok: false, error: { code, message } });

/** 실행 주체로 사람 없이 부르는 설정. 환경을 읽기 전이라 어느 토큰도 싣지 않는다 */
const baseConfig = (run: Pick<WorkflowRun, "tenantId" | "runnerId">, env: KernelEnv): KernelConfig =>
    ({ ...kernelFor(run.tenantId, systemPrincipal("workflow"), env), runner: { kind: "person", userId: run.runnerId }, appCredentials: NO_CREDENTIALS });

/** 실행이 따르는 환경: 그 실행의 워크플로가 놓인 프로젝트의 코디네이터가 도는 설정. 하나라도 없으면 `undefined` 다 */
const runSpec = async (run: Pick<WorkflowRun, "tenantId" | "runId">, config: KernelConfig): Promise<EnvironmentSpec | undefined> =>
{
    const record = await config.store.getWorkflowRun(run.tenantId, run.runId);
    const workflow = record === undefined ? undefined : await config.store.getWorkflow(run.tenantId, record.workflowId);
    const project = workflow === undefined ? undefined : await config.store.getProject(run.tenantId, workflow.projectId);

    return project === undefined ? undefined : deploymentSpec(project.coordinator.instanceId, config);
};

/** 실행 주체로 앱을 부르는 설정과 HTTP 가 나갈 수 있는 곳. 환경을 읽지 못하면 토큰도 HTTP 도 닫는다 */
export const runnerConfig = async (run: Pick<WorkflowRun, "tenantId" | "runId" | "runnerId">, env: KernelEnv = kernelEnv()): Promise<{ readonly config: KernelConfig; readonly networking: Networking | undefined }> =>
{
    const base = baseConfig(run, env);
    const spec = await runSpec(run, base);

    return spec === undefined
        ? { config: base, networking: undefined }
        : { config: { ...base, appCredentials: spec.computer.app_credentials }, networking: spec.config.networking };
};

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
        case "forbidden":
            return failure("forbidden", `${node.app}.${node.tool} 은 앱 화면에서만 부르는 도구라 워크플로에서 부를 수 없어요. 다른 도구를 써 주세요`);
        case "not-found":
            return failure("not_found", `${node.app} 앱에 ${node.tool} 도구가 없어요. 도구 이름을 확인해 주세요`);
        case "invalid":
            return failure("invalid", `${node.app}.${node.tool} 에 넘긴 값이 맞지 않아요`);
        default:
            return failure("unreachable", `${node.app} 앱에 닿지 못했어요(${reason}). 잠시 뒤 다시 실행해 주세요`);
    }
};

/** 도구에 넘길 수 있는 값(객체)인가. 배열 · 글 · 수는 부르지 않고 `invalid` 로 돌려준다 */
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

/** 몸을 1MB(`LIMITS.callBytes`)까지만 읽는다. 넘으면 그만 읽고 넘었다고 알린다 */
const cappedText = async (response: Response): Promise<{ readonly text: string; readonly over: boolean }> =>
{
    const reader = response.body?.getReader();
    const chunks: Array<Uint8Array> = [];
    let size = 0;

    for (let read = await reader?.read(); read !== undefined && !read.done; read = await reader?.read())
    {
        size += read.value.byteLength;
        if (size > LIMITS.callBytes)
        {
            await reader?.cancel();

            return { text: Buffer.concat(chunks).toString("utf8"), over: true };
        }

        chunks.push(read.value);
    }

    return { text: Buffer.concat(chunks).toString("utf8"), over: false };
};

/** HTTP 답의 몸. JSON 이면 읽은 값이고 아니면 글이다. 1MB 를 넘으면 앞부분만 남기고 잘랐다고 적는다 */
const bodyOf = async (response: Response): Promise<Json> =>
{
    const { text, over } = await cappedText(response);
    if (over)
    {
        return { truncated: true, preview: text.slice(0, LIMITS.callBytes / 4) };
    }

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
export const workflowHost = async (run: WorkflowRun, env: KernelEnv = kernelEnv(), options: HostOptions = {}): Promise<WorkflowHost> =>
{
    const { config, networking } = await runnerConfig(run, env);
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

            if (!isRecord(node.input))
            {
                return failure("invalid", `${node.app}.${node.tool} 에는 객체를 넘겨 주세요. 넘길 값이 없으면 {} 를 넘깁니다`);
            }

            const called = await callAppTool(node.app, node.tool, node.input, {}, config, { caller: "workflow" });

            if (!called.ok)
            {
                return appFailure(node, called.reason);
            }

            const read = toolValue(called.value);

            return read.error ? failure("tool_error", typeof read.value === "string" && read.value !== "" ? read.value : `${node.app}.${node.tool} 이 실패했어요`) : { ok: true, value: read.value };
        },
        agent: async (node, index) => awaitAgentNode(run, index, node, env, options.timer),
        http: async (node) =>
        {
            const host = URL.canParse(node.url) ? new URL(node.url).hostname : "";
            if (networking === undefined || !hostAllowed(networking, host))
            {
                return failure("refused", `${node.url} 은 이 프로젝트의 환경이 허용하지 않는 주소라 보내지 않았어요. 환경의 네트워크 허용 목록에 그 호스트를 더해 주세요`);
            }

            try
            {
                const response = await send(node.url, {
                    method: node.method,
                    headers: node.method === "GET" ? node.headers : { "content-type": "application/json", ...node.headers },
                    ...(node.method === "GET" ? {} : { body: JSON.stringify(node.body) }),
                    signal: AbortSignal.timeout(30_000),
                    // ⚠ 넘겨주기를 따라가지 않는다. 허용 목록은 처음 주소만 보므로, 넘겨준 곳은 코드가 3xx 를 받고 다시 부른다
                    redirect: "manual",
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
        approve: async (node, index) =>
        {
            const answer = await awaitWorkflowWait(run, index, node, env, options.timer);

            // ⚠ 답이 없으면 7일을 기다린 것이다. 엔진의 `approvalOutcome` 이 timeout 으로 읽는다
            return answer === undefined ? { answer: undefined, waitedMs: LIMITS.waitMs } : { answer: isRecord(answer) && answer.approved === true, waitedMs: 0 };
        },
        sleep: async (node) =>
        {
            const ms = node.kind === "sleep" ? node.ms : Math.max(0, Date.parse(node.at) - Date.now());

            await new Promise((resolve) => setTimeout(resolve, Math.min(ms, LIMITS.waitMs)));
        },
        wait: async (node, index) => ({ payload: await awaitWorkflowWait(run, index, node, env, options.timer) }),
    };
};
