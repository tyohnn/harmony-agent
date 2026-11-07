import { randomUUID } from "node:crypto";

import { QUESTION_TOOL } from "@os-playground/session";

import { appHookOutput } from "./app-turn";
import { mustAsk } from "./instances";
import { DENIED, questionAnswer } from "./question";
import { MEASURED_AT, type RealTurn } from "./real";
import type { RunContext } from "./run";
import type { FromRunner, HookOutput, PermissionAnswer } from "./runner/wire";
import { SLICE_PARKED, type SliceWatch } from "./slice";

// 실물 차례(`real.ts`)가 실행기의 훅 · 승인 물음에 지어 보내는 답과, 그 사이에 `os` 창구의 장부에 적는 것. 판정은 모두 서버가 한다.

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);


export const toolCallOf = (input: unknown): { readonly toolUseId: string; readonly toolName: string; readonly toolInput: unknown } | undefined =>
    isRecord(input) && typeof input.tool_use_id === "string" && typeof input.tool_name === "string" ? { toolUseId: input.tool_use_id, toolName: input.tool_name, toolInput: input.tool_input } : undefined;

const ASK_DEFINITION: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "정의의 도구 정책이 늘 묻기예요." } };

export const ASK_FAILED: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "이 도구를 써도 되는지 확인하지 못했어요." } };

const ASK_WIDENING: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "지금 대화보다 보는 사람이 많은 자리에 써요." } };

/**
 * 훅 하나의 답(서버가 판정한다). DM 의 더 넓은 쓰기 → 앱의 넣은 값 고치기 → 정의의 늘 묻기 차례로 보고, 아무것도 아니면 빈 답이다.
 * 차례 끝의 Stop 훅이면 실행기에게 문맥을 재라고 한다.
 *
 * ⚠ DM 에서 더 넓은 자리에 쓰는 호출은 정의의 「늘 묻기」와 같은 길로 사람에게 돌려보낸다(2026-11-06). 권한 방식이 「자동」이어도 묻는다.
 */
export const hookAnswer = async (context: RunContext, turn: RealTurn, name: string, input: unknown): Promise<{ readonly output: HookOutput; readonly measure: boolean }> =>
{
    const call = name === "PreToolUse" ? toolCallOf(input) : undefined;
    const widened = call === undefined || turn.widening === undefined ? undefined : await turn.widening.check(call.toolUseId, call.toolName, call.toolInput);

    if (widened !== undefined)
    {
        return { output: ASK_WIDENING, measure: false };
    }

    const ask = call !== undefined && mustAsk(turn.definition?.alwaysAsk ?? [], call.toolName);
    const apps = turn.apps?.prepareInput === undefined || turn.apps.afterTool === undefined ? undefined : { prepareInput: turn.apps.prepareInput, afterTool: turn.apps.afterTool };
    const fromApp = await appHookOutput(name, input, apps, ask);

    if (fromApp !== undefined)
    {
        return { output: fromApp, measure: false };
    }

    if (ask)
    {
        return { output: ASK_DEFINITION, measure: false };
    }

    return { output: {}, measure: name === MEASURED_AT && !context.signal.aborted };
};

/**
 * 승인 하나의 답(서버가 판정한다). 사람에게 묻고(`permission.asked` → `ask` → `permission.answered`) 그 답을 실행기의 말로 옮긴다.
 *
 * ⚠ 더 넓은 자리에 쓰는 물음은 「항상 허용」을 두지 않는다. 허락 하나는 그 호출 하나에만 쓰인다.
 */
export const permissionAnswer = async (context: RunContext, turn: RealTurn, asked: Extract<FromRunner, { type: "permission" }>, watch?: SliceWatch): Promise<PermissionAnswer> =>
{
    const requestId = randomUUID();

    // ⚠ 앞 조각에서 사람이 허락하고 멈춘 호출이면 다시 묻지 않는다. 허락 하나는 같은 도구 · 같은 넣은 값의 호출 한 번에만 쓰인다(`slice.ts`)
    if (watch?.takeApproved(asked.toolName, asked.input) === true)
    {
        return { behavior: "allow", keepRules: false };
    }

    // ⚠ 에이전트의 객관식 물음은 승인이 아니라 질문 카드로 묻고, 답을 도구 입력의 `answers` 에 실어 허락한다(2026-11-06)
    if (asked.toolName === QUESTION_TOOL)
    {
        return questionAnswer(context, requestId, asked);
    }

    const widened = turn.widening?.asked(asked.toolUseId);

    context.emit({ kind: "permission.asked", requestId, toolUseId: asked.toolUseId, toolName: asked.toolName, input: asked.input, canAlwaysAllow: widened === undefined && asked.canAlwaysAllow, ...(widened === undefined ? {} : { widening: widened.widening }) });

    // ⚠ 조각으로 도는 차례는 사람의 답을 부드러운 마감까지만 기다린다. 그 뒤로는 거절로 풀고 조각을 멈춘다(`slice.ts`)
    const decision = watch === undefined ? await context.ask(requestId) : await watch.wait(context.ask(requestId), { requestId, toolUseId: asked.toolUseId, toolName: asked.toolName, input: asked.input });

    if (decision === "parked")
    {
        return { behavior: "deny", message: SLICE_PARKED };
    }

    if (context.signal.aborted)
    {
        return { behavior: "deny", message: DENIED, interrupt: true };
    }

    context.emit({ kind: "permission.answered", requestId, decision });

    if (widened !== undefined)
    {
        if (decision === "deny")
        {
            return { behavior: "deny", message: widened.refusal };
        }

        await turn.widening?.allow(asked.toolUseId);

        return { behavior: "allow", keepRules: false };
    }

    switch (decision)
    {
        case "allow":
            return { behavior: "allow", keepRules: false };
        case "always":
            return { behavior: "allow", keepRules: true };
        case "deny":
            return { behavior: "deny", message: DENIED };
    }
};


/** 호출이 끝났거나 거절된 것을 알리는 훅. 그 호출은 창구에서 더 받지 않는다 */
export const SETTLING: ReadonlyArray<string> = ["PostToolUse", "PostToolUseFailure", "PermissionDenied"];

/** 창구의 장부에 쓰기를 기다린다. 쓰지 못하면 기록만 남기고 `false` 다 */
export const settled = async (work: Promise<void> | undefined, what: string): Promise<boolean> =>
{
    try
    {
        await work;

        return true;
    }
    catch (error: unknown)
    {
        console.error(`[kernel] os 창구의 장부에 쓰지 못했어요(${what})`, error);

        return false;
    }
};

/**
 * 클로드 코드가 훅으로 알린 시스템 도구의 호출을 창구에 적는다(`system-tools/remote.ts`). 창구는 적어 둔 호출만 처리하므로, 모델이 셸에서
 * 열쇠로 창구를 직접 불러 권한의 물음을 건너뛰지 못한다. 묻기로 답할 호출(`held`)은 붙든 채로 적고, 끝났거나 거절된 호출은 지운다. 적지 못한 호출은
 * 창구가 찾지 못해 거절하는 쪽으로 닫힌다.
 */
export const noteSystemCall = async (turn: RealTurn, name: string, input: unknown, held: boolean): Promise<void> =>
{
    const call = toolCallOf(input);
    const work = call === undefined ? undefined : name === "PreToolUse" ? turn.system?.expect?.(call.toolUseId, call.toolName, call.toolInput, held) : SETTLING.includes(name) ? turn.system?.settle?.(call.toolUseId) : undefined;

    await settled(work, `${name} ${call?.toolUseId ?? ""}`);
};

/** 붙들기를 적지 못한 승인의 답. 사람이 허락해도 창구가 그 호출을 붙들지 못했으므로 거절한다 */
export const HOLD_FAILED = "이 도구 호출을 안전하게 기다리지 못해서 거절했어요. 다시 시도해 주세요.";
