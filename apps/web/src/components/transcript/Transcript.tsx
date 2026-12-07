"use client";

import { Fragment, useRef, useState, type ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
} from "@os-playground/ui/components/message-scroller";
import { ArrowDown, Reply } from "@os-playground/ui/icons";
import { currentActivity, planSnapshot, turnTokens, type Answers, type Decision, type SessionView, type SpeakerRef } from "@os-playground/session";

import { CallWidgets } from "@/components/apps/CallWidgets";
import { Markdown } from "@/components/Markdown";
import { approvalNote, approvalSide, type ApprovalSide } from "@/lib/approvals";

import { CallsGroup } from "./CallsGroup";
import { AnsweredQuestion, QuestionCard } from "./QuestionCard";
import { ApprovalCard, BackgroundChip, ChangesCard, PlanCard, QueuedTurn, RunningIndicator, SaidTurn } from "./turns";

/**
 * 대화. 사용자 메시지가 오른쪽에, 답과 도구 호출과 카드가 왼쪽에 차례대로 서고, 실행되는 턴의 끝에 작업 카드와 실행 중 표시가,
 * 맨 아래에 대기열의 말이 선다.
 *
 * ⚠ **답의 글을 선택하면 「답글」 단추가 뜬다.** 누르면 선택한 글이 입력칸에 「발췌」로 붙는다(실물 앱의 답글 달기).
 * ⚠ 대화는 제 안에서 구르고, 사람이 한 말이 한 턴의 닻이다(`Conversation` 블록과 같은 스크롤러).
 * ⚠ 이번 턴에 백그라운드로 띄운 명령이 있으면 턴의 끝에 「백그라운드 명령어 1개 완료, 2개 실행 중 ›」 칩이 서고, 누르면
 *    백그라운드 작업 사이드 패널이 열린다(화면 사진, 2026-11-05).
 * ⚠ 접힌 도구 호출 묶음은 종류별 요약과 더하고 뺀 줄 수를 적는다(`CallsGroup`).
 * ⚠ 실행되는 동안 작업 목록이 있으면 실행 중 표시 바로 위에 「마지막 메시지 이전의 플랜」 카드가 선다(화면 사진). 마지막으로 끝낸
 *    작업과 진행 중인 작업만 보이고(`planSnapshot`), 목록 전체와 끝난 뒤의 목록은 「계획」 사이드 패널에서 본다.
 * ⚠ 실행 중 표시는 실행되는 도구의 설명과 걸린 시간, 또는 걸린 시간 · 토큰 · 생각 중이다(`currentActivity` · `turnTokens`).
 * ⚠ 대기열의 말은 실행되는 턴 뒤에 보낼 메시지이라 실행 중 표시 아래에 선다.
 * ⚠ **승인 카드는 그 턴을 시작한 사람만 누른다(12b).** 남이 시작한 턴이면 단추 없이 「… 님의 승인을 기다리고 있어요」로 선다
 *    (`approvalSide`). 들어온 사람(`viewer`)을 모르는 동안은 단추를 잠근다. 다른 사람이 만든 프로젝트의 대화(`viewOnly`)는 누가 시작했든 단추가 서지
 *    않는다(2026-11-18).
 * ⚠ 대화 사이에 끼우는 줄(`between`, 2026-11-23): 키 `k` 의 줄은 턴 `k` 개 뒤에 선다(0 이면 맨 앞, 턴 수면 맨 끝). 프로젝트 화면이 뿌리 작업의 카드를
 *    그 작업이 바뀐 때의 자리에 끼운다(`lib/taskCards.ts`).
 */
export interface TranscriptActions
{
    readonly answer: (requestId: string, decision: Decision) => void;
    /** 객관식 질문에 답한다. `undefined` 면 건너뛴 것이다. 잠금은 승인과 같은 `answering` 을 쓴다 */
    readonly answerQuestion: (requestId: string, answers: Answers | undefined) => void;
    /** 답을 넘기는 중이거나 넘긴 질문의 번호. 그 카드의 단추는 이벤트가 카드를 거둘 때까지 잠긴다 */
    readonly answering: ReadonlySet<string>;
    /** 「바뀐 파일」 카드의 턴과 누른 파일. 「모두 보기」면 파일이 없다 */
    readonly openChanges: (turnId: string, path?: string) => void;
    readonly sendNow: (queueId: string) => void;
    readonly removeQueued: (queueId: string) => void;
    readonly reply: (excerpt: string) => void;
    readonly sessionFile: (path: string) => string;
    /** 대화의 칩 「백그라운드 명령어 …」를 누르면 백그라운드 작업 사이드 패널을 연다 */
    readonly openBackground: () => void;
}

interface Selection
{
    readonly text: string;
    readonly top: number;
    readonly left: number;
}

export function Transcript({ view, runningSince, background, actions, viewer, viewOnly = false, between }: {
    readonly view: SessionView;
    readonly runningSince?: number;
    /** 들어온 사람의 번호. 승인 카드가 내가 시작한 턴인지 가린다 */
    readonly viewer?: string;
    /** 다른 사람이 만든 프로젝트의 대화면 `true`(2026-11-18). 승인 카드에 단추 대신 「보기만 할 수 있어요.」가 선다 */
    readonly viewOnly?: boolean;
    /** 이번 턴에 띄운 백그라운드 명령의 칩 글(`backgroundChip`). 비우면 칩이 서지 않는다 */
    readonly background?: string;
    readonly actions: TranscriptActions;
    /** 대화 사이에 끼우는 줄. 키는 그 앞에 선 턴의 수다 */
    readonly between?: ReadonlyMap<number, ReactNode>;
})
{
    const area = useRef<HTMLDivElement>(null);
    const [selection, setSelection] = useState<Selection | null>(null);
    const sideOf = (startedBy: SpeakerRef | undefined): ApprovalSide => approvalSide(startedBy, viewer, viewOnly);
    const noteOf = (startedBy: SpeakerRef | undefined, what: "승인" | "답"): { readonly note?: string } =>
    {
        const note = approvalNote(sideOf(startedBy), startedBy, what);

        return note === undefined ? {} : { note };
    };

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
    const plan = planSnapshot(view.todos);

    return (
        <div ref={area} className="relative flex min-h-0 flex-1 flex-col" onMouseUp={pick}>
            <MessageScrollerProvider autoScroll defaultScrollPosition="last-anchor">
                <MessageScroller data-slot="transcript" className="min-h-0 flex-1">
                    <MessageScrollerViewport aria-label="대화">
                        <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-5 px-4 py-6">
                            {view.turns.map((turn, index) => (
                                <Fragment key={turn.id}>
                                    {between?.has(index) === true ? <MessageScrollerItem messageId={`between-${index}`}>{between.get(index)}</MessageScrollerItem> : null}
                                    <MessageScrollerItem messageId={turn.id} scrollAnchor={turn.kind === "said"}>
                                        {turn.kind === "said"
                                            ? <SaidTurn text={turn.text} attachments={turn.attachments} excerpts={turn.excerpts} {...(turn.relay === undefined ? {} : { relay: turn.relay })} {...(turn.person === undefined ? {} : { person: turn.person })} sessionFile={actions.sessionFile} />
                                            : null}
                                        {turn.kind === "replied" ? <div data-reply><Markdown text={turn.text} /></div> : null}
                                        {turn.kind === "calls" ? <><CallsGroup calls={turn.calls} /><CallWidgets calls={turn.calls} /></> : null}
                                        {turn.kind === "approval" && turn.decision === undefined
                                            ? (
                                                <ApprovalCard
                                                    toolName={turn.toolName}
                                                    input={turn.input}
                                                    canAlwaysAllow={turn.canAlwaysAllow}
                                                    {...(turn.rules === undefined ? {} : { rules: turn.rules })}
                                                    {...(turn.widening === undefined ? {} : { widening: turn.widening })}
                                                    pending={actions.answering.has(turn.requestId) || sideOf(turn.startedBy) === "unknown"}
                                                    onAnswer={(decision) => actions.answer(turn.requestId, decision)}
                                                    {...noteOf(turn.startedBy, "승인")}
                                                />
                                            )
                                            : null}
                                        {turn.kind === "question"
                                            ? (turn.answers === undefined
                                                ? (
                                                    <QuestionCard
                                                        questions={turn.questions}
                                                        pending={actions.answering.has(turn.requestId) || sideOf(turn.startedBy) === "unknown"}
                                                        onAnswer={(answers) => actions.answerQuestion(turn.requestId, answers)}
                                                        {...noteOf(turn.startedBy, "답")}
                                                    />
                                                )
                                                : <AnsweredQuestion questions={turn.questions} answers={turn.answers} skipped={turn.skipped === true} />)
                                            : null}
                                        {turn.kind === "changes" ? <ChangesCard files={turn.files} onOpen={(path) => actions.openChanges(turn.id, path)} /> : null}
                                        {turn.kind === "notice" ? <p className="text-center text-[length:var(--ui-text-xs)] text-muted-foreground">{turn.text}</p> : null}
                                    </MessageScrollerItem>
                                </Fragment>
                            ))}
                            {between?.has(view.turns.length) === true ? <MessageScrollerItem messageId={`between-${view.turns.length}`}>{between.get(view.turns.length)}</MessageScrollerItem> : null}
                            {background === undefined
                                ? null
                                : (
                                    <MessageScrollerItem messageId="background">
                                        <BackgroundChip text={background} onOpen={actions.openBackground} />
                                    </MessageScrollerItem>
                                )}
                            {busy && plan.length > 0
                                ? (
                                    <MessageScrollerItem messageId="plan">
                                        <PlanCard todos={plan} />
                                    </MessageScrollerItem>
                                )
                                : null}
                            {busy && runningSince !== undefined
                                ? (
                                    <MessageScrollerItem messageId="running">
                                        <RunningIndicator since={runningSince} activity={currentActivity(view)} turnTokens={turnTokens(view)} />
                                    </MessageScrollerItem>
                                )
                                : null}
                            {view.queue.map((queued) => (
                                <MessageScrollerItem key={queued.queueId} messageId={queued.queueId}>
                                    <QueuedTurn queued={queued} {...(viewOnly ? {} : { controls: { onSendNow: () => actions.sendNow(queued.queueId), onRemove: () => actions.removeQueued(queued.queueId) } })} />
                                </MessageScrollerItem>
                            ))}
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
