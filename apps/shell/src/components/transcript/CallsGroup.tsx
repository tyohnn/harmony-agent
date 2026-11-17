"use client";

import { useState } from "react";

import { hasPending, needsGroup, ToolCallRow, ToolCalls, type ToolCall } from "@os-playground/blocks/tool-calls";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@os-playground/ui/components/collapsible";
import { ChevronDown } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";
import { invocationTextOf } from "@os-playground/apps";
import { callsSummary, describeCall, formatInput, type Call } from "@os-playground/session";

import { lineCounts } from "@/lib/background";

/**
 * 잇달아 호출한 도구 호출의 그룹. 접힌 줄이 종류별로 센 요약과 더하고 뺀 줄 수를 적는다(실물 앱의 화면 사진, 2026-11-05:
 * 「생성됨 파일 8개, 실행됨 명령 11개, 3개 실패 +1230 −0 ▸」). 요약은 `callsSummary`(`packages/session`)가 짓는다.
 *
 * ⚠ **그룹의 헤더를 여기서 그리고, 펴면 서는 줄은 블록의 `ToolCallRow` 를 쓴다.** 블록 `ToolCalls` 의 헤더 텍스트(`labels.count`)는
 *    글자만 받아서 초록 · 빨강 줄 수를 그 안에 넣을 수 없다. 블록은 고치지 않으므로 헤더만 같은 모양으로 새로 그렸다.
 *    헤더의 여백과 글씨와 셰브런은 블록의 헤더와 같게 둔다. 블록이 바뀌면 이 헤더도 함께 맞춘다.
 * ⚠ 호출이 하나면 묶지 않고 블록이 줄 하나로 그린다(블록의 `needsGroup`). 멈춰 선 호출이 섞이면 처음부터 펴 둔다(`hasPending`).
 * ⚠ 하위 에이전트의 페이지도 이 그룹을 쓴다. 그 페이지는 읽기만 하므로 이 조각은 콜백을 받지 않는다.
 * ⚠ 앱의 도구는 도구 설명이 적은 텍스트로 줄을 세운다. 실행되는 동안은 `openai/toolInvocation/invoking`, 끝나면 `invoked` 다(ChatGPT 와 같다).
 *    적지 않았으면 다른 도구와 같은 한 줄이다(7b).
 */
const labelOf = (call: Call): string =>
{
    const meta = call.app?.toolMeta ?? call.widget?.toolMeta;
    const phase = call.status === "running" ? "invoking" : call.status === "succeeded" ? "invoked" : undefined;

    return (phase === undefined ? undefined : invocationTextOf(meta, phase)) ?? describeCall(call.name, call.input);
};

const toToolCall = (call: Call): ToolCall =>
{
    const intent = call.input["description"];

    return {
        id: call.id,
        name: call.name,
        label: labelOf(call),
        ...(typeof intent === "string" && intent !== "" ? { intent } : {}),
        status: call.status,
        input: formatInput(call.input),
        ...(call.output === undefined ? {} : { output: call.output }),
    };
};

export function CallsGroup({ calls }: { readonly calls: ReadonlyArray<Call> })
{
    const shown = calls.map(toToolCall);
    const [open, setOpen] = useState(() => hasPending(shown));

    if (!needsGroup(shown))
    {
        return <ToolCalls calls={shown} />;
    }

    const summary = callsSummary(calls);
    const counts = lineCounts(summary);

    return (
        <Collapsible open={open} onOpenChange={setOpen} data-slot="tool-calls" className="flex flex-col gap-1">
            <CollapsibleTrigger className="-mx-2.5 flex w-[calc(100%+20px)] items-center gap-2 rounded-[var(--surface-radius-sm)] px-2.5 py-2 text-left text-[length:var(--ui-text-xs)] leading-[var(--ui-line-height-xs)] text-muted-foreground outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50">
                <span className="min-w-0 truncate">{summary.text}</span>
                {counts.added === undefined && counts.removed === undefined
                    ? null
                    : (
                        <span data-slot="line-counts" className="flex shrink-0 gap-1 font-mono tabular-nums">
                            {counts.added === undefined ? null : <span className="text-success">{counts.added}</span>}
                            {counts.removed === undefined ? null : <span className="text-destructive">{counts.removed}</span>}
                        </span>
                    )}
                <ChevronDown aria-hidden className={cn("size-3 shrink-0 transition-transform", open ? "" : "-rotate-90")} />
                <span className="flex-1" />
            </CollapsibleTrigger>
            <CollapsibleContent>
                <div className="divide-y divide-border overflow-hidden rounded-[var(--surface-radius-sm)] border border-border">
                    {shown.map((call) => <ToolCallRow key={call.id} call={call} detail="foldable" />)}
                </div>
            </CollapsibleContent>
        </Collapsible>
    );
}
