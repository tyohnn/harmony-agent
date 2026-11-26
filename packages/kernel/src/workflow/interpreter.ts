import {
    decideReplay,
    isJson,
    LIMITS,
    parseNode,
    parseDefinition,
    SDK_MODULE,
    type Definition,
    type Json,
    type Step,
    type WorkflowNode,
} from "@os-playground/workflows";
import { newQuickJSWASMModule, type QuickJSContext, type QuickJSHandle } from "quickjs-emscripten";

import { PRELUDE_SOURCE, SDK_MODULE_SOURCE } from "./sdk-module";

/** 실행을 실패로 닫는 까닭. 문구는 코드를 쓴 에이전트가 그것만 보고 고칠 수 있게 적는다 */
export interface RunError
{
    readonly code: "load" | "definition" | "bad_call" | "diverged" | "over_limit" | "thrown" | "stuck" | "bad_output" | "timeout" | "memory" | "cpu";
    readonly message: string;
}

/**
 * 코드를 한 번 처음부터 돌린 결과.
 *
 * - `done`: `run` 이 끝났다. 돌려준 값(없으면 null)이 실행의 결과다.
 * - `nodes`: 기록 끝 다음의 새 노드를 냈다. 커널이 그것을 실행해 기록에 더한 뒤 다시 돌린다.
 * - `failed`: 실행을 실패로 닫는다.
 */
export type TickResult =
    | { readonly kind: "done"; readonly output: Json }
    | { readonly kind: "nodes"; readonly nodes: ReadonlyArray<WorkflowNode> }
    | { readonly kind: "failed"; readonly error: RunError };

export interface Limits
{
    readonly tickMs: number;
    readonly memoryBytes: number;
}

const DEFAULT_LIMITS: Limits = { tickMs: LIMITS.tickMs, memoryBytes: LIMITS.memoryBytes };

const MEMORY_ERROR: RunError = { code: "memory", message: "코드가 메모리 한도를 넘겨 멈췄어요. 끝나지 않는 재귀가 있는지 보고, 큰 값은 드라이브에 두고 필요한 만큼만 받아 주세요" };

const errorText = (context: QuickJSContext, handle: QuickJSHandle): string =>
{
    const dumped: unknown = context.dump(handle);
    if (typeof dumped === "object" && dumped !== null && "message" in dumped && typeof dumped.message === "string")
    {
        return dumped.message;
    }

    return String(dumped);
};

/** 엔진이 낸 오류가 시간 · 메모리 · 호출 깊이 한도 때문인지 가린다 */
const limitError = (message: string): RunError | undefined =>
{
    if (/interrupted/i.test(message))
    {
        return { code: "timeout", message: `코드가 한 번에 ${LIMITS.tickMs / 1000}초 넘게 걸려 멈췄어요. 끝나지 않는 반복이 있는지 보고, 긴 계산은 ctx.agent() 에 맡겨 주세요` };
    }

    return /out of memory|stack overflow|Aborted|Maximum call stack/i.test(message) ? MEMORY_ERROR : undefined;
};

const bytesOf = (text: string): number => Buffer.byteLength(text, "utf8");

/** 한 번 돌리기의 자리. 핸들을 모아 두었다가 끝날 때 한꺼번에 놓는다 */
interface Session
{
    readonly context: QuickJSContext;
    /** 핸들을 자리에 맡긴다. 끝날 때 아직 살아 있으면 놓는다 */
    readonly own: (handle: QuickJSHandle) => QuickJSHandle;
    readonly close: () => void;
}

/**
 * 새 wasm 모듈 · 런타임 · 컨텍스트를 짓고 prelude 를 돌린다. 모듈 로더는 `@harmony/workflow` 하나만 답한다.
 *
 * ⚠ **wasm 모듈도 한 번 돌리기마다 새로 짓는다**(약 5ms). 스택 넘침 같은 엔진 안의 실패가 모듈을 망가뜨려도(Aborted) 다음 실행이나 다른 실행에 번지지 않고,
 *    버린 모듈의 메모리는 통째로 돌아간다.
 */
const open = async (limits: Limits, onCall: (payload: string) => string): Promise<Session & { readonly makeCtx: QuickJSHandle }> =>
{
    const runtime = (await newQuickJSWASMModule()).newRuntime();
    const deadline = Date.now() + limits.tickMs;
    runtime.setMemoryLimit(limits.memoryBytes);
    runtime.setMaxStackSize(512 * 1024);
    runtime.setInterruptHandler(() => Date.now() > deadline);
    runtime.setModuleLoader((name) => name === SDK_MODULE ? SDK_MODULE_SOURCE : { error: new Error(`"${name}" 는 import 할 수 없어요. import 는 "${SDK_MODULE}" 하나만 받아요`) });

    const context = runtime.newContext();
    const handles: Array<QuickJSHandle> = [];
    const own = (handle: QuickJSHandle): QuickJSHandle =>
    {
        handles.push(handle);

        return handle;
    };
    const close = (): void =>
    {
        // 엔진이 이미 망가졌으면 놓기도 실패한다. 모듈째 버리므로 삼킨다
        try
        {
            for (const handle of handles.reverse())
            {
                if (handle.alive)
                {
                    handle.dispose();
                }
            }

            context.dispose();
            runtime.dispose();
        }
        catch
        {
            // 버린 모듈은 JavaScript 의 GC 가 통째로 거둔다
        }
    };

    const send = context.newFunction("__workflow_node", (payload) => context.newString(onCall(context.getString(payload))));
    context.setProp(context.global, "__workflow_node", send);
    send.dispose();
    const makeCtx = own(context.unwrapResult(context.evalCode(PRELUDE_SOURCE, "prelude.js")));

    return { context, own, close, makeCtx };
};

type Loaded = { readonly definition: QuickJSHandle; readonly meta: Definition } | { readonly error: RunError };

/** 모듈을 돌려 `export default` 를 꺼내고 이름과 트리거를 읽는다 */
const load = (session: Session, source: string): Loaded =>
{
    const { context, own } = session;
    const evaluated = context.evalCode(source, "workflow.js", { type: "module" });
    if (evaluated.error !== undefined)
    {
        const message = errorText(context, own(evaluated.error));

        return { error: limitError(message) ?? { code: "load", message: `코드를 읽지 못했어요: ${message}` } };
    }

    const definition = own(context.getProp(own(evaluated.value), "default"));
    const hasRun = context.typeof(own(context.getProp(definition, "run"))) === "function";
    const parsed = parseDefinition(context.typeof(definition) === "object" ? context.dump(definition) : undefined);
    if ("issue" in parsed || !hasRun)
    {
        return { error: { code: "definition", message: "issue" in parsed ? parsed.issue : "defineWorkflow 에 async run(ctx) 를 적어 주세요" } };
    }

    return { definition, meta: parsed.definition };
};

/** 엔진이 던진 것(Aborted · 메모리)을 실패로 옮긴다. 그 밖의 것은 커널의 버그라 그대로 던진다 */
const guard = async <T>(body: () => Promise<T>, onLimit: (error: RunError) => T): Promise<T> =>
{
    try
    {
        return await body();
    }
    catch (error)
    {
        const limit = limitError(error instanceof Error ? `${error.name} ${error.message}` : String(error));
        if (limit === undefined)
        {
            throw error;
        }

        return onLimit(limit);
    }
};

/**
 * 배포할 때 코드를 한 번 읽어 이름과 트리거를 꺼낸다. `run` 은 부르지 않는다.
 * ⚠ 실행할 때와 같은 prelude 뒤에서 읽는다. 모듈의 맨 위 코드가 배포 때만 시계나 난수를 써서 트리거를 다르게 내지 못한다.
 */
export const describeWorkflow = async (source: string, limits: Limits = DEFAULT_LIMITS): Promise<{ readonly definition: Definition } | { readonly error: RunError }> =>
    guard(async () =>
    {
        const session = await open(limits, () => JSON.stringify({ kind: "stop" }));
        try
        {
            const loaded = load(session, source);

            return "error" in loaded ? loaded : { definition: loaded.meta };
        }
        finally
        {
            session.close();
        }
    }, (error) => ({ error }));

/**
 * 코드를 처음부터 한 번 돌린다(다시 돌리기 한 번). 끝난 노드은 기록에서 답하고, 기록 끝 다음의 호출은 모아 돌려준다.
 *
 * ⚠ **기록과 다른 호출 · 단계 상한 · 모양이 틀리거나 너무 큰 호출은 코드가 잡아도 실행을 닫는다.** 그 답은 약속을 영영 풀지 않고, 돌린 뒤에 실패로 본다.
 *    코드의 try/catch 로 빠져나가 다른 길을 가게 두면 기록이 코드와 어긋난다.
 * ⚠ 기록 끝 다음의 호출에는 풀리지 않는 약속을 준다. 그래서 새 호출 뒤의 코드는 이번에 돌지 않고, 커널이 결과를 기록한 다음 번에 돈다.
 *    `Promise.all` 처럼 한 번에 여러 새 호출을 내면 낸 차례대로 돌려주되, 100개(`LIMITS.callsPerTick`)를 넘으면 닫는다.
 */
export const tick = async (
    source: string,
    input: Json,
    journal: ReadonlyArray<Step>,
    limits: Limits = DEFAULT_LIMITS,
): Promise<TickResult> =>
{
    let index = 0;
    let fatal: RunError | undefined;
    const nodes: Array<WorkflowNode> = [];
    const stop = JSON.stringify({ kind: "stop" });

    const onCall = (payload: string): string =>
    {
        if (fatal !== undefined)
        {
            return stop;
        }

        if (bytesOf(payload) > LIMITS.callBytes)
        {
            fatal = { code: "bad_call", message: `ctx 호출 하나에 넘기는 값은 ${LIMITS.callBytes / 1024 / 1024}MB 까지예요. 큰 값은 드라이브에 두고 경로를 넘겨 주세요` };

            return stop;
        }

        const parsed = parseNode(JSON.parse(payload));
        if ("issue" in parsed)
        {
            fatal = { code: "bad_call", message: parsed.issue.message };

            return stop;
        }

        const decision = decideReplay(journal, index, parsed.node);
        index += 1;
        switch (decision.kind)
        {
            case "replay":
                return JSON.stringify({ kind: "replay", outcome: decision.outcome });
            case "new":
                if (nodes.length >= LIMITS.callsPerTick)
                {
                    fatal = { code: "over_limit", message: `한 번에 시작할 수 있는 단계는 ${LIMITS.callsPerTick}개까지예요. ctx.each 의 concurrency 를 줄여 주세요` };

                    return stop;
                }

                nodes.push(parsed.node);

                return JSON.stringify({ kind: "new" });
            case "diverged":
                fatal = {
                    code: "diverged",
                    message: `${index}번째 단계가 이전 실행과 달라졌어요(전 ${decision.expected} · 후 ${decision.got}). 같은 입력에는 같은 단계가 나오게 고쳐 주세요`,
                };

                return stop;
            case "over_limit":
                fatal = { code: "over_limit", message: `실행 하나는 단계를 ${LIMITS.steps}번까지 할 수 있어요. 일을 나눠 따로 실행해 주세요` };

                return stop;
        }
    };

    const failed = (error: RunError): TickResult => ({ kind: "failed", error });

    return guard(async () =>
    {
        const session = await open(limits, onCall);
        const { context, own } = session;
        try
        {
            // 입력은 코드가 돌기 전에 해석기의 JSON.parse 로 읽는다. 식으로 돌리면 "__proto__" 키가 프로토타입을 바꿔 JSON 과 다른 모양이 된다
            const parsedInput = context.evalCode(`JSON.parse(${JSON.stringify(JSON.stringify(input))})`, "input.js");
            if (parsedInput.error !== undefined)
            {
                return failed(limitError(errorText(context, own(parsedInput.error))) ?? MEMORY_ERROR);
            }

            const loaded = load(session, source);
            if ("error" in loaded)
            {
                return failed(loaded.error);
            }

            const ctx = own(context.unwrapResult(context.callFunction(session.makeCtx, context.undefined, own(parsedInput.value))));
            const started = context.callFunction(own(context.getProp(loaded.definition, "run")), loaded.definition, ctx);
            if (started.error !== undefined)
            {
                const message = errorText(context, own(started.error));

                return failed(fatal ?? limitError(message) ?? { code: "thrown", message });
            }

            const promise = own(started.value);
            const jobs = context.runtime.executePendingJobs(-1);
            if (jobs.error !== undefined)
            {
                const message = errorText(context, own(jobs.error));

                return failed(fatal ?? limitError(message) ?? { code: "thrown", message });
            }

            const state = context.getPromiseState(promise);
            if (state.type === "fulfilled")
            {
                own(state.value);
            }
            else if (state.type === "rejected")
            {
                own(state.error);
            }

            if (fatal !== undefined)
            {
                return failed(fatal);
            }

            switch (state.type)
            {
                case "fulfilled":
                {
                    const value: unknown = context.dump(state.value);
                    const output = value === undefined ? null : value;
                    if (!isJson(output))
                    {
                        return failed({ code: "bad_output", message: "run 이 돌려준 값을 기록에 남길 수 없어요. 글 · 숫자 · 목록처럼 JSON 으로 쓸 수 있는 값을 돌려주세요" });
                    }

                    return bytesOf(JSON.stringify(output)) > LIMITS.outputBytes
                        ? failed({ code: "bad_output", message: `run 이 돌려줄 수 있는 값은 ${LIMITS.outputBytes / 1024 / 1024}MB 까지예요. 큰 값은 드라이브에 두고 경로를 돌려주세요` })
                        : { kind: "done", output };
                }
                case "rejected":
                {
                    const message = errorText(context, state.error);

                    return failed(limitError(message) ?? { code: "thrown", message });
                }
                case "pending":
                    return nodes.length > 0
                        ? { kind: "nodes", nodes }
                        : failed({ code: "stuck", message: "run 이 아무 단계도 시작하지 않고 멈춰 있어요. 기다리려면 ctx.sleep() · ctx.waitFor() · ctx.approve() 를 써 주세요" });
            }
        }
        finally
        {
            session.close();
        }
    }, failed);
};
