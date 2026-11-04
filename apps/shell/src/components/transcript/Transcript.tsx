"use client";

import { useRef, useState } from "react";

import { ToolCalls } from "@os-playground/blocks/tool-calls";
import type { ToolCall } from "@os-playground/blocks/tool-calls";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
} from "@os-playground/ui/components/message-scroller";
import { ArrowDown, Reply } from "@os-playground/ui/icons";
import { activityLabel, describeCall, formatInput, shownTodos, type Call, type Decision, type SessionView } from "@os-playground/session";

import { Markdown } from "@/components/Markdown";
import { TaskList } from "@/components/panels/PlanPanel";

import { ApprovalCard, ChangesCard, QueuedTurn, RunningIndicator, SaidTurn } from "./turns";

/**
 * 대화. 사람의 말이 오른쪽에, 답과 도구 호출과 카드가 왼쪽에 차례대로 서고, 맨 아래에 도는 중 표시와 대기열의 말이 선다.
 *
 * ⚠ **답의 글을 고르면 「답글」 단추가 뜬다.** 누르면 고른 글이 입력칸에 「발췌」로 붙는다(실물 앱의 답글 달기).
 * ⚠ 대화는 제 안에서 구르고, 사람이 한 말이 한 차례의 닻이다(`Conversation` 블록과 같은 스크롤러).
 * ⚠ 도는 동안 작업 목록이 있으면 도는 중 표시 바로 위에 작업 카드가 선다(화면 사진). 끝난 뒤에는 「계획」 곁칸에서 본다.
 * ⚠ 도는 중 표시의 글은 도는 도구 호출의 설명이다(`activityLabel`).
 */
export interface TranscriptActions
{
    readonly answer: (requestId: string, decision: Decision) => void;
    readonly answering: boolean;
    readonly openChanges: (path?: string) => void;
    readonly sendNow: (queueId: string) => void;
    readonly removeQueued: (queueId: string) => void;
    readonly reply: (excerpt: string) => void;
    readonly sessionFile: (path: string) => string;
}

const toToolCall = (call: Call): ToolCall =>
{
    const intent = call.input["description"];

    return {
        id: call.id,
        name: call.name,
        label: describeCall(call.name, call.input),
        ...(typeof intent === "string" && intent !== "" ? { intent } : {}),
        status: call.status,
        input: formatInput(call.input),
        ...(call.output === undefined ? {} : { output: call.output }),
    };
};

interface Selection
{
    readonly text: string;
    readonly top: number;
    readonly left: number;
}

export function Transcript({ view, runningSince, actions }: { readonly view: SessionView; readonly runningSince?: number; readonly actions: TranscriptActions })
{
    const area = useRef<HTMLDivElement>(null);
    const [selection, setSelection] = useState<Selection | null>(null);

    const pick = (): void =>
    {
        const chosen = window.getSelection();
        const text = chosen?.toString().trim() ?? "";
        const anchor = chosen?.anchorNode?.parentElement?.closest("[data-reply]");

        if (chosen === null || text === "" || anchor === null || anchor === undefined || area.current === null || chosen.rangeCount === 0)
        {
            setSelection(null);

            return;
        }

        const rect = chosen.getRangeAt(0).getBoundingClientRect();
        const box = area.current.getBoundingClientRect();

        setSelection({ text, top: rect.top - box.top - 40, left: Math.max(8, rect.left - box.left + rect.width / 2 - 36) });
    };

    const busy = view.status === "starting" || view.status === "running" || view.status === "waiting";

    return (
        <div ref={area} className="relative flex min-h-0 flex-1 flex-col" onMouseUp={pick}>
            <MessageScrollerProvider autoScroll defaultScrollPosition="last-anchor">
                <MessageScroller data-slot="transcript" className="min-h-0 flex-1">
                    <MessageScrollerViewport aria-label="대화">
                        <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-5 px-4 py-6">
                            {view.turns.map((turn) => (
                                <MessageScrollerItem key={turn.id} messageId={turn.id} scrollAnchor={turn.kind === "said"}>
                                    {turn.kind === "said"
                                        ? <SaidTurn text={turn.text} attachments={turn.attachments} excerpts={turn.excerpts} sessionFile={actions.sessionFile} />
                                        : null}
                                    {turn.kind === "replied" ? <div data-reply><Markdown text={turn.text} /></div> : null}
                                    {turn.kind === "calls" ? <ToolCalls calls={turn.calls.map(toToolCall)} /> : null}
                                    {turn.kind === "approval" && turn.decision === undefined
                                        ? (
                                            <ApprovalCard
                                                toolName={turn.toolName}
                                                input={turn.input}
                                                canAlwaysAllow={turn.canAlwaysAllow}
                                                pending={actions.answering}
                                                onAnswer={(decision) => actions.answer(turn.requestId, decision)}
                                            />
                                        )
                                        : null}
                                    {turn.kind === "changes" ? <ChangesCard files={turn.files} onOpen={actions.openChanges} /> : null}
                                    {turn.kind === "notice" ? <p className="text-center text-[length:var(--ui-text-xs)] text-muted-foreground">{turn.text}</p> : null}
                                </MessageScrollerItem>
                            ))}
                            {view.queue.map((queued) => (
                                <MessageScrollerItem key={queued.queueId} messageId={queued.queueId}>
                                    <QueuedTurn queued={queued} onSendNow={() => actions.sendNow(queued.queueId)} onRemove={() => actions.removeQueued(queued.queueId)} />
                                </MessageScrollerItem>
                            ))}
                            {busy && shownTodos(view.todos).length > 0
                                ? (
                                    <MessageScrollerItem messageId="tasks">
                                        <Card data-slot="tasks" className="px-4 py-3 text-[length:var(--ui-text-sm)]"><TaskList todos={view.todos} /></Card>
                                    </MessageScrollerItem>
                                )
                                : null}
                            {busy && runningSince !== undefined
                                ? (
                                    <MessageScrollerItem messageId="running">
                                        <RunningIndicator since={runningSince} label={activityLabel(view)} />
                                    </MessageScrollerItem>
                                )
                                : null}
                        </MessageScrollerContent>
                    </MessageScrollerViewport>
                    <MessageScrollerButton>
                        <ArrowDown aria-hidden />
                        <span className="sr-only">맨 아래로</span>
                    </MessageScrollerButton>
                </MessageScroller>
            </MessageScrollerProvider>
            {selection === null
                ? null
                : (
                    <Button
                        size="sm"
                        variant="secondary"
                        className="absolute z-10 shadow-md"
                        style={{ top: selection.top, left: selection.left }}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() =>
                        {
                            actions.reply(selection.text);
                            setSelection(null);
                            window.getSelection()?.removeAllRanges();
                        }}
                    >
                        <Reply data-icon="inline-start" aria-hidden />
                        답글
                    </Button>
                )}
        </div>
    );
}
