import { randomUUID } from "node:crypto";

import type { HookEvent } from "@anthropic-ai/claude-agent-sdk";

import { modeOf, QUESTION_TOOL } from "@os-playground/session";

import { appHookOutput, ORG_ASK_REASON } from "./app-turn";
import { mustAsk } from "./instances";
import { DENIED, questionAnswer } from "./question";
import type { RealTurn } from "./real";
import type { RunContext } from "./run";
import type { FromRunner, HookOutput, PermissionAnswer } from "./runner/wire";
import { SETTLING, SLICE_PARKED, type SliceWatch } from "./slice";
import { OS_SERVER } from "./system-tools/registry";

// 실물 턴(`real.ts`)이 실행기의 훅 · 승인 질문에 지어 보내는 답과, 그 사이에 `os` 창구의 DB 에 적는 것. 판정은 모두 서버가 한다.

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 턴이 끝날 때 문맥의 항목별 크기를 측정하는 훅이다. 측정한 것은 결과(`session.finished`) 바로 뒤에 `context.usage` 로 낸다.
 *
 * ⚠ **결과를 받은 뒤에 물으면 늦을 때가 있다.** 프롬프트를 텍스트 하나로 넘긴 `query()` 는 결과가 오고 CLI 가 쉬는 상태가 되면 SDK 가
 *    CLI 의 입력을 닫는다(훅도 승인 함수도 없으면 결과가 오자마자 닫는다). 닫힌 뒤에 물으면 「Query closed before response
 *    received」로 실패하고, 2026-11-05 에 훅 없이 실물로 호출했을 때 실제로 그렇게 실패했다. Stop 훅이 실행되는 동안에는 CLI 가 훅의
 *    답을 기다리므로 세션이 반드시 살아 있다. 그동안 턴의 끝이 측정한 시간만큼 늦어진다(짧은 대화에서 0.4초쯤).
 * ⚠ 결과 앞에 Stop 훅이 오지 않는 턴이 있다. 백그라운드 작업이 끝나고 SDK 가 다시 낸 두 번째 결과와 멈춘 턴의 결과가
 *    그렇다(녹화 `20261105-002634.jsonl` · `20261105-002531.jsonl`). 그때는 결과를 받은 뒤에 한 번 묻고, 실패하면 이벤트 없이 넘어간다.
 */
export const MEASURED_AT: HookEvent = "Stop";

export const toolCallOf = (input: unknown): { readonly toolUseId: string; readonly toolName: string; readonly toolInput: unknown } | undefined =>
    isRecord(input) && typeof input.tool_use_id === "string" && typeof input.tool_name === "string" ? { toolUseId: input.tool_use_id, toolName: input.tool_name, toolInput: input.tool_input } : undefined;

const ASK_DEFINITION: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "정의의 도구 정책이 항상 묻기예요." } };

const ASK_ORG: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: ORG_ASK_REASON } };

export const ASK_FAILED: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "이 도구를 써도 되는지 확인하지 못했어요." } };

const ASK_WIDENING: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "지금 세션보다 보는 사람이 많은 곳에 써요." } };

/**
 * 훅 하나의 답(서버가 판정한다). DM 의 더 넓은 쓰기 → 앱의 넣은 값 고치기 → 정의의 항상 묻기 차례로 보고, 아무것도 아니면 빈 답이다.
 * 턴 끝의 Stop 훅이면 실행기에게 문맥을 재라고 한다.
 *
 * ⚠ DM 에서 더 넓은 곳에 쓰는 호출은 정의의 「항상 묻기」와 같은 경로로 사람에게 돌려보낸다(2026-11-06). 권한 방식이 「자동」이어도 묻는다.
 */
export const hookAnswer = async (context: RunContext, turn: RealTurn, name: string, input: unknown): Promise<{ readonly output: HookOutput; readonly measure: boolean }> =>
{
    const call = name === "PreToolUse" ? toolCallOf(input) : undefined;
    const widened = call === undefined || turn.widening === undefined ? undefined : await turn.widening.check(call.toolUseId, call.toolName, call.toolInput);

    if (widened !== undefined)
    {
        return { output: ASK_WIDENING, measure: false };
    }

    const orgAsks = call !== undefined && mustAsk(turn.apps?.alwaysAsk ?? [], call.toolName);
    const ask = orgAsks || (call !== undefined && mustAsk(turn.definition?.alwaysAsk ?? [], call.toolName));
    const apps = turn.apps?.prepareInput === undefined || turn.apps.afterTool === undefined ? undefined : { prepareInput: turn.apps.prepareInput, afterTool: turn.apps.afterTool };
    const fromApp = await appHookOutput(name, input, apps, ask, orgAsks ? ORG_ASK_REASON : undefined);

    if (fromApp !== undefined)
    {
        return { output: fromApp, measure: false };
    }

    if (ask)
    {
        return { output: orgAsks ? ASK_ORG : ASK_DEFINITION, measure: false };
    }

    return { output: {}, measure: name === MEASURED_AT && !context.signal.aborted };
};

/**
 * 승인 하나의 답(서버가 판정한다). 사람에게 묻고(`permission.asked` → `ask` → `permission.answered`) 그 답을 실행기의 말로 옮긴다.
 *
 * ⚠ 더 넓은 곳에 쓰는 질문은 「항상 허용」을 두지 않는다. 허락 하나는 그 호출 하나에만 쓰인다.
 * ⚠ 「항상 허용」으로 받을 규칙은 물을 때 미리 선택해 질문(`permission.asked` 의 `rules`)에 담고, 사람이 「항상 허용」으로 답하면 그 규칙만 DB 에 적은 뒤에
 *    답을 보낸다(`permission-rules.ts`). 받을 규칙이 없으면(시작한 사람이 없는 턴 · 붙든 호출(`holdsUntilAnswered`) · 더 넓은 곳의 질문 · 물은 도구의
 *    규칙이 없는 제안) 「항상 허용」을 두지 않고, 그 답이 와도 이 호출 하나만 허락한다.
 */
export const permissionAnswer = async (context: RunContext, turn: RealTurn, asked: Extract<FromRunner, { type: "permission" }>, watch?: SliceWatch): Promise<PermissionAnswer> =>
{
    const requestId = randomUUID();

    // ⚠ 에이전트의 객관식 질문은 승인이 아니라 질문 카드로 묻고, 답을 도구 입력의 `answers` 에 담아 허락한다(2026-11-06)
    if (asked.toolName === QUESTION_TOOL)
    {
        return questionAnswer(context, requestId, asked);
    }

    const widened = turn.widening?.asked(asked.toolUseId);

    // ⚠ 앞 조각에서 사람이 허락하고 멈춘 호출이면 다시 묻지 않는다. 허락 하나는 같은 도구 · 같은 넣은 값의 호출 한 번에만 쓰인다(`slice.ts`).
    //    질문과 답은 이벤트로 남기고, 더 넓은 곳의 쓰기면 그 허락을 창구의 DB 에 다시 적는다
    if (watch?.takeApproved(asked.toolName, asked.input) === true)
    {
        context.emit({ kind: "permission.asked", requestId, toolUseId: asked.toolUseId, toolName: asked.toolName, input: asked.input, canAlwaysAllow: false, ...(widened === undefined ? {} : { widening: widened.widening }) });
        context.emit({ kind: "permission.answered", requestId, decision: "allow" });

        if (widened !== undefined)
        {
            await turn.widening?.allow(asked.toolUseId);
        }

        return { behavior: "allow", keepRules: false };
    }

    const offered = widened !== undefined || holdsUntilAnswered(turn, asked.toolName) ? [] : turn.rules?.offer(asked.toolName, asked.suggestions ?? []) ?? [];

    context.emit({ kind: "permission.asked", requestId, toolUseId: asked.toolUseId, toolName: asked.toolName, input: asked.input, canAlwaysAllow: offered.length > 0, ...(offered.length === 0 ? {} : { rules: offered }), ...(widened === undefined ? {} : { widening: widened.widening }) });

    // ⚠ 조각으로 실행되는 턴은 사람의 답을 부드러운 마감까지만 기다린다. 그 뒤로는 거절로 풀고 조각을 멈춘다(`slice.ts`)
    const decision = watch === undefined ? await context.ask(requestId) : await watch.wait(context.ask(requestId), { requestId, toolUseId: asked.toolUseId, toolName: asked.toolName, input: asked.input });

    if (decision === "parked")
    {
        context.forget?.(requestId);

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
        {
            // ⚠ 질문에 담은 규칙만 적는다. 실행기가 그 뒤에 보낸 메시지는 보지 않는다
            if (offered.length === 0)
            {
                return { behavior: "allow", keepRules: false };
            }

            await turn.rules?.remember(offered);

            return { behavior: "allow", keepRules: true, rules: offered.map((rule) => ({ ...rule })) };
        }
        case "deny":
            return { behavior: "deny", message: DENIED };
    }
};

/** 창구의 DB 에 쓰기를 기다린다. 쓰지 못하면 기록만 남기고 `false` 다 */
export const settled = async (work: Promise<void> | undefined, what: string): Promise<boolean> =>
{
    try
    {
        await work;

        return true;
    }
    catch (error: unknown)
    {
        console.error(`[kernel] os 창구의 DB 에 쓰지 못했어요(${what})`, error);

        return false;
    }
};

/**
 * 클로드 코드가 훅으로 알린 시스템 도구의 호출을 창구에 적는다(`system-tools/remote.ts`). 창구는 적어 둔 호출만 처리하므로, 실행기 안의 무엇이
 * 연결에 도구 호출을 끼워 넣어도 권한의 질문을 건너뛰지 못한다. 묻기로 답할 호출(`held`)은 붙든 채로 적고, 끝났거나 거절된 호출은 삭제한다. 적지 못한 호출은
 * 창구가 찾지 못해 거절하는 쪽으로 닫힌다.
 */
export const noteSystemCall = async (turn: RealTurn, name: string, input: unknown, held: boolean): Promise<void> =>
{
    const call = toolCallOf(input);
    const work = call === undefined ? undefined : name === "PreToolUse" ? turn.system?.expect?.(call.toolUseId, call.toolName, call.toolInput, held) : SETTLING.has(name) ? turn.system?.settle?.(call.toolUseId) : undefined;

    await settled(work, `${name} ${call?.toolUseId ?? ""}`);
};

/** SDK 가 사람에게 묻지 않고 스스로 정하는 권한 방식. 「자동」은 분류기가, 「모든 권한 허용」은 묻지 않고 허용한다 */
const SDK_DECIDES = new Set(["auto", "bypassPermissions"]);

/**
 * 훅이 빈 답이어도 사람이 허락할 때까지 창구가 받지 않을 호출인가(Vercel 보안 리뷰 #21 · #22, 2026-11-08). `os` 의 쓰기 도구(묻지 않는 목록에 없는 것)이고
 * 권한 방식이 SDK 가 사람에게 묻는 쪽이면 붙든 채로 적는다.
 *
 * ⚠ 훅이 빈 답을 보낸 뒤 SDK 가 승인 질문(`canUseTool`)을 보내기까지의 틈에, 모델이 셸에서 키와 도구 호출 번호로 창구를 먼저 호출하면 사람이 거절해도
 *    쓰기가 남았다. 그 틈을 막으려고 처음부터 붙들고, 사람이 허락하면 승인의 답 앞에 푼다(`clear`).
 * ⚠ 그래서 이 호출에는 「항상 허용」을 두지 않는다. 규칙이 생기면 SDK 가 묻지 않고 호출하는데 창구는 붙든 채라 거절한다.
 * ⚠ 「자동」 · 「모든 권한 허용」은 사람의 허락이 없어 붙들면 풀 신호가 없다. 그 방식에서 셸로 분류기를 앞지르는 틈은 `os` 키를 제거해 좁혔다(2026-11-08, 연결로 잇는다). 관에 끼워 넣는 남은 경로는 C-6 의 격리가 닫는다.
 */
export const holdsUntilAnswered = (turn: Pick<RealTurn, "options" | "system">, toolName: string): boolean =>
    toolName.startsWith(`mcp__${OS_SERVER}__`) && !(turn.system?.allowedTools ?? []).includes(toolName) && !SDK_DECIDES.has(modeOf(turn.options?.mode).key);

/** 붙들기를 적지 못한 승인의 답. 사람이 허락해도 창구가 그 호출을 붙들지 못했으므로 거절한다 */
export const HOLD_FAILED = "이 도구 호출을 안전하게 기다리지 못해서 거절했어요. 다시 시도해 주세요.";
