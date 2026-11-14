import type { Decision } from "@os-playground/session";

import type { HookOutput } from "./runner/wire";

/**
 * 턴 하나를 함수 한도 안쪽에서 끊는 조각(2026-11-07, `docs/decisions/2026-11-06-에이전트의-턴은-Workflow-SDK-의-단계로-나눠-실행하고-durable-harness-는-쓰지-않는다.md`).
 * 실물 턴(`real.ts`)이 마감을 받으면 이것으로 도구의 경계에서 멈추고, 다음 조각이 같은 대화를 `resume` 으로 이어 간다.
 *
 * ⚠ **도구의 경계에서 끊는다.** 부드러운 마감이 지나면 새 도구를 여는 `PreToolUse` 를 「다음 조각에서 다시 호출해 달라」는 거절로 답하고, 도구 하나가 끝난
 *    훅(`PostToolUse` 등)에서 멈춘다. 반쯤 실행된 도구가 생기지 않는다.
 * ⚠ **딱딱한 마감은 경계가 오지 않을 때만 쓴다**(앱의 MCP 도구가 답하지 않을 때). 그때 실행되던 호출은 끝났는지 모르는 호출(`cut`)로 넘긴다.
 * ⚠ 마감 뒤에도 실행되던 다른 호출이 있으면 그 호출이 끝날 때까지 멈추지 않는다. 함께 실행되던 호출을 반쯤에서 끊지 않기 위해서다.
 * ⚠ **사람의 답은 부드러운 마감까지만 기다린다.** 그 뒤로는 그 호출을 거절로 풀고 조각을 멈춘다. 답은 단계 밖에서 기다리고(Workflow 의 훅), 허락이면
 *    다음 조각에서 같은 도구 · 같은 넣은 값의 호출 한 번을 묻지 않고 통과시킨다(`approved`).
 * ⚠ Bash 의 `timeout` 을 남은 시간에 맞춰 줄이는 일은 아직 하지 않는다. `updatedInput` 이 권한의 질문을 건너뛰는지 실물로 확인하지 못했다.
 */
export interface SliceDeadlines
{
    /** 이 시각(epoch ms)이 지나면 다음 도구의 경계에서 멈춘다 */
    readonly soft: number;
    /** 이 시각이 지나면 경계를 기다리지 않고 멈춘다 */
    readonly hard: number;
    /** 앞 조각에서 사람이 허락한 호출. 같은 도구 · 같은 넣은 값의 호출 한 번을 묻지 않고 통과시킨다 */
    readonly approved?: { readonly toolName: string; readonly input: unknown };
}

export interface SlicedCall
{
    readonly toolUseId: string;
    readonly toolName: string;
}

/** 사람의 답을 기다리느라 멈춘 질문 */
export interface ParkedAsk extends SlicedCall
{
    readonly requestId: string;
    readonly input: unknown;
}

export type SliceOutcome =
    | { readonly kind: "finished" }
    | {
        readonly kind: "sliced";
        readonly reason: "deadline" | "approval";
        /** 마감 뒤에 열려다 거절한 호출. 다음 조각에서 다시 호출한다 */
        readonly retry: ReadonlyArray<SlicedCall>;
        /** 실행되던 중에 끊겨 끝났는지 모르는 호출 */
        readonly cut: ReadonlyArray<SlicedCall>;
        /** 사람의 답을 기다리느라 맡겨 둔 질문. 승인이 함께 서면 여럿이다 */
        readonly parked: ReadonlyArray<ParkedAsk>;
    };

export const SLICE_RETRY = "이 턴의 시간이 다 되어 이 도구를 지금 열지 않았어요. 이어지는 조각에서 같은 도구를 다시 호출해 주세요.";

export const SLICE_PARKED = "사람의 답을 기다리느라 이 조각을 멈췄어요. 답이 오면 이어지는 조각에서 알려 드릴게요.";

const RETRY_LATER: HookOutput = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: SLICE_RETRY } };

/** 호출이 끝났거나 거절된 것을 알리는 훅. 그 호출은 `os` 창구에서도 더 받지 않는다(`real-answers.ts`) */
export const SETTLING: ReadonlySet<string> = new Set(["PostToolUse", "PostToolUseFailure", "PermissionDenied"]);

export interface SliceWatch
{
    /** 멈추기로 했는지. 정하면 실행기에 멈춤을 한 번 보낸다 */
    readonly stopping: boolean;
    /**
     * 훅 하나를 본다. 마감 뒤에 새 도구를 열려 하면 거절하는 답(`output`)을 돌려준다. `stop` 이면 그 훅의 답을 보낸 뒤에 `stop()` 을 호출한다
     */
    hook(name: string, call: SlicedCall | undefined): { readonly output?: HookOutput; readonly stop: boolean };
    /** 경계에서 멈춘다. 이미 멈추기로 했으면 아무것도 하지 않는다 */
    stop(): void;
    /** 사람의 답을 부드러운 마감까지 기다린다. 그때까지 답이 없으면 그 질문을 맡겨 두고 멈추며 `parked` 다 */
    wait(answer: Promise<Decision>, ask: ParkedAsk): Promise<Decision | "parked">;
    /** 앞 조각에서 허락한 호출이면 그 허락을 쓰고 `true` 다. 허락 하나는 한 번만 쓴다 */
    takeApproved(toolName: string, input: unknown): boolean;
    outcome(): SliceOutcome;
    /** 딱딱한 마감의 시계를 치운다 */
    dispose(): void;
}

/** 칸의 차례를 가지런히 한 JSON. 장부(`jsonb`)를 다녀오며 칸의 차례가 바뀌어도 같은 넣은 값이면 같다 */
const canonical = (value: unknown): string =>
    JSON.stringify(value, (_key, inner: unknown) =>
        (typeof inner === "object" && inner !== null && !Array.isArray(inner) ? Object.fromEntries(Object.entries(inner).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))) : inner));

/** `onStop` 은 실행기에 멈춤을 보낸다. 한 조각에 한 번만 호출한다 */
export const sliceWatch = (deadlines: SliceDeadlines, onStop: () => void, now: () => number = Date.now): SliceWatch =>
{
    const open = new Map<string, SlicedCall>();
    const retry: Array<SlicedCall> = [];
    let reason: "deadline" | "approval" | undefined;
    const parked: Array<ParkedAsk> = [];
    let approved = deadlines.approved;

    const halt = (why: "deadline" | "approval"): void =>
    {
        if (reason === undefined)
        {
            reason = why;
            onStop();
        }
    };

    const hard = setTimeout(() => halt("deadline"), Math.max(0, deadlines.hard - now()));

    hard.unref();

    return {
        get stopping(): boolean
        {
            return reason !== undefined;
        },
        hook: (name, call) =>
        {
            if (call === undefined)
            {
                return { stop: false };
            }

            if (name === "PreToolUse")
            {
                if (reason !== undefined || now() >= deadlines.soft)
                {
                    retry.push(call);

                    // ⚠ 실행되고 있는 다른 호출이 있으면 멈추지 않는다. 그 호출이 끝난 경계에서 멈추고, 끝나지 않으면 딱딱한 마감이 멈춘다
                    return { output: RETRY_LATER, stop: open.size === 0 };
                }

                open.set(call.toolUseId, call);

                return { stop: false };
            }

            if (SETTLING.has(name))
            {
                open.delete(call.toolUseId);

                return { stop: now() >= deadlines.soft };
            }

            return { stop: false };
        },
        stop: () => halt("deadline"),
        wait: async (answer, ask) =>
        {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const deadline = new Promise<"parked">((resolve) =>
            {
                timer = setTimeout(() => resolve("parked"), Math.max(0, deadlines.soft - now()));
            });
            const decided = await Promise.race([answer, deadline]);

            clearTimeout(timer);

            if (decided === "parked")
            {
                parked.push(ask);
                open.delete(ask.toolUseId);
                halt("approval");
            }

            return decided;
        },
        takeApproved: (toolName, input) =>
        {
            if (approved === undefined || approved.toolName !== toolName || canonical(approved.input) !== canonical(input))
            {
                return false;
            }

            approved = undefined;

            return true;
        },
        outcome: () => (reason === undefined ? { kind: "finished" } : { kind: "sliced", reason, retry: [...retry], cut: [...open.values()], parked: [...parked] }),
        dispose: () => clearTimeout(hard),
    };
};

const listOf = (calls: ReadonlyArray<SlicedCall>): string => calls.map((call) => `${call.toolName}(${call.toolUseId})`).join(", ");

/**
 * 다음 조각의 모델 입력. 끊긴 호출을 다시 실행하지 않고, 어느 호출을 다시 호출할지와 어느 호출이 끝났는지 모르는지를 알린다(durable-harness 의 recovery note 와 같은 생각).
 * 사람의 답을 기다리느라 멈췄으면 그 답을 알린다.
 */
export const carryNote = (outcome: Extract<SliceOutcome, { kind: "sliced" }>, answers: ReadonlyMap<string, Decision> = new Map()): string =>
{
    const lines = ["[이어 가기] 앞 조각이 함수의 시간 한도 안쪽에서 멈췄어요. 같은 대화를 그대로 이어 가 주세요."];

    for (const ask of outcome.parked)
    {
        const answered = answers.get(ask.requestId);

        lines.push(answered === undefined || answered === "deny"
            ? `사람이 ${ask.toolName} 호출을 허락하지 않았어요. 다른 방법을 찾아 주세요.`
            : `사람이 ${ask.toolName} 호출을 허락했어요. 같은 넣은 값으로 다시 호출해 주세요.`);
    }

    if (outcome.retry.length > 0)
    {
        lines.push(`열지 않은 호출: ${listOf(outcome.retry)}. 아직 필요하면 다시 호출해 주세요.`);
    }

    if (outcome.cut.length > 0)
    {
        lines.push(`실행되던 중에 끊긴 호출: ${listOf(outcome.cut)}. 끝났는지 모르니 결과를 먼저 확인하고, 그대로 다시 실행하지 마세요.`);
    }

    return lines.join("\n");
};
