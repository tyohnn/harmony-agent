"use client";

import { startTransition, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import type { RootTaskCard } from "@os-playground/agents";
import { ConversationSkeleton } from "@os-playground/blocks/conversation";
import { fold, isBusy, type TurnOptions } from "@os-playground/session";

import { postToChannelAction } from "@/app/(app)/_lib/channelActions";
import { interruptAction, removeQueuedAction, sendQueuedNowAction } from "@/app/(app)/_lib/sessionActions";
import { StageDock, StagePane } from "@/components/apps/StageParts";
import { ViewOnlyNote } from "@/components/channel/ViewOnlyNote";
import { Composer } from "@/components/composer/Composer";
import { storedOptions, storeOptions } from "@/components/session/turnOptions";
import { Transcript } from "@/components/transcript/Transcript";
import { paths } from "@/lib/paths";
import { useSessionEvents } from "@/lib/useSessionEvents";
import { cardSlots, turnMarks } from "@/lib/taskCards";
import { useViewer } from "@/lib/useViewer";

import { TaskCardLines } from "./TaskCardLines";
import { useAnswers } from "./useAnswers";

/**
 * 프로젝트 화면의 가운데(2026-11-17). 코디네이터의 채널 세션 하나가 머리 아래에 대화로 서고, 입력칸의 말은 프로젝트 채널에 남겨 코디네이터가 받는다
 * (`postToChannelAction`, 커널의 `sendToChannel`). 사람이 코디네이터와 나누는 대화가 이 한 줄기다.
 *
 * ⚠ 채널 세션이 아직 없으면(처음 여는 프로젝트) 머리 아래에 소개 한 줄과 입력칸만 선다. 첫 말을 보내면 커널이 채널 세션을 열고, 서버가 다시 그려
 *    그 세션의 번호를 받는다(`router.refresh()`). 그 뒤의 대화는 이벤트(SSE)가 그린다.
 * ⚠ 첨부는 아직 채널로 보내지 못한다. 첨부가 있으면 보내지 않고 알린다. `@` 멘션도 아직 이 입력칸에서 찾지 않는다.
 * ⚠ 팀원의 세션은 오른쪽 「세션」 탭에 선다. 코디네이터가 `thread.open` 으로 연 세션도 같다.
 * ⚠ 다른 사람이 만든 프로젝트는 보기만 한다(2026-11-18, `viewOnly`). 입력칸 대신 「보기만 할 수 있어요」가 서고 승인 카드에 단추가 없다.
 * ⚠ 이 대화가 채널 본문이라 뿌리 작업의 한 줄 카드(2026-11-23, 보드 4단계)를 그 작업이 마지막으로 바뀐 때의 자리에 끼운다(`cardSlots`). 이벤트의 시각은
 *    채널 세션이 열린 때부터 잰 값이라 열린 때(`startedAt`)가 함께 온다. 채널 세션이 아직 없으면 카드는 소개 아래에 선다.
 */
interface PaneProps
{
    readonly projectId: string;
    readonly coordinator: string | undefined;
    readonly header: ReactNode;
    readonly intro: ReactNode;
    /** 다른 사람이 만든 프로젝트라 보기만 한다. 서버도 같은 규칙으로 막는다 */
    readonly viewOnly: boolean;
    /** 뿌리 작업의 카드와 담당자의 이름. 누르면 그 작업의 스레드 패널을 연다 */
    readonly cards: { readonly list: ReadonlyArray<RootTaskCard>; readonly names: Readonly<Record<string, string>>; readonly onOpen: (taskId: string) => void };
}

function ViewOnlyDock()
{
    return <StageDock className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pb-3"><ViewOnlyNote /></StageDock>;
}

function Dock({ projectId, coordinator, busy, sessionId, excerpts, onExcerptsChange, onSent }: {
    readonly projectId: string;
    readonly coordinator: string | undefined;
    readonly busy: boolean;
    readonly sessionId: string | undefined;
    /** 대화의 답에서 「답글」로 붙인 발췌. 보낼 때 인용으로 말 앞에 붙는다 */
    readonly excerpts: ReadonlyArray<string>;
    readonly onExcerptsChange: (excerpts: ReadonlyArray<string>) => void;
    readonly onSent: () => void;
})
{
    const [options, setOptions] = useState<TurnOptions>(storedOptions);
    const [failure, setFailure] = useState<string | null>(null);

    return (
        <StageDock className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pb-3">
            {failure === null ? null : <p role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{failure}</p>}
            <Composer
                busy={busy}
                options={options}
                onOptionsChange={(next) =>
                {
                    setOptions(next);
                    storeOptions(next);
                }}
                excerpts={excerpts}
                onExcerptsChange={onExcerptsChange}
                connectors={[]}
                {...(coordinator === undefined ? {} : { idlePlaceholder: `${coordinator}에게 말해 보세요` })}
                {...(sessionId === undefined ? {} : { onInterrupt: () => startTransition(async () => void (await interruptAction(sessionId))) })}
                onSubmit={async (draft) =>
                {
                    if (draft.uploads.length > 0)
                    {
                        setFailure("코디네이터에게는 아직 파일을 붙여 보낼 수 없어요. 글만 보내 주세요.");

                        return false;
                    }

                    const text = [...excerpts.map((excerpt) => `> ${excerpt}`), draft.text].join("\n\n");
                    const sent = await postToChannelAction("project", projectId, text, options);

                    setFailure(sent.ok ? null : sent.error);

                    if (sent.ok)
                    {
                        onExcerptsChange([]);
                        onSent();
                    }

                    return sent.ok;
                }}
            />
        </StageDock>
    );
}

/** 채널 세션이 있는 가운데. 그 세션의 이벤트를 받아 대화로 그린다 */
export function CoordinatorSession({ sessionId, startedAt, ...props }: PaneProps & { readonly sessionId: string; readonly startedAt: string | undefined })
{
    const router = useRouter();
    const { events, lost } = useSessionEvents(sessionId);
    const viewer = useViewer();
    const view = useMemo(() => fold(events.map((timed) => timed.event)), [events]);
    const marks = useMemo(() => turnMarks(events), [events]);
    const answers = useAnswers(sessionId);
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);
    const { list, names, onOpen } = props.cards;
    const between = new Map([...cardSlots(list, marks, startedAt, view.turns.length)].map(([slot, cards]) => [slot, <TaskCardLines key={slot} cards={cards} names={names} onOpen={onOpen} />] as const));

    return (
        <div className="flex h-full min-h-0 flex-col">
            {props.header}
            <StagePane>
                {lost
                    ? <div className="flex-1">{props.intro}</div>
                    : events.length === 0
                        ? <div className="mx-auto w-full max-w-3xl px-4 py-6"><ConversationSkeleton /></div>
                        : (
                            <Transcript
                                view={view}
                                between={between}
                                {...(viewer === undefined ? {} : { viewer })}
                                viewOnly={props.viewOnly}
                                actions={{
                                    answer: answers.answer,
                                    answerQuestion: answers.answerQuestion,
                                    answering: answers.answering,
                                    openChanges: () => router.push(paths.session(sessionId)),
                                    sendNow: (queueId) => startTransition(async () => void (await sendQueuedNowAction(sessionId, queueId))),
                                    removeQueued: (queueId) => startTransition(async () => void (await removeQueuedAction(sessionId, queueId))),
                                    reply: (excerpt) => setExcerpts((current) => [...current, excerpt]),
                                    sessionFile: (path) => paths.fileRawApi(sessionId, path),
                                    openBackground: () => router.push(paths.session(sessionId)),
                                }}
                            />
                        )}
            </StagePane>
            {answers.failure === null ? null : <p role="alert" className="mx-auto w-full max-w-3xl px-4 text-[length:var(--ui-text-xs)] text-destructive">{answers.failure}</p>}
            {props.viewOnly ? <ViewOnlyDock /> : <Dock projectId={props.projectId} coordinator={props.coordinator} busy={isBusy(view)} sessionId={sessionId} excerpts={excerpts} onExcerptsChange={setExcerpts} onSent={() => undefined} />}
        </div>
    );
}

/** 채널 세션이 아직 없는 가운데. 첫 말을 보내면 서버가 다시 그려 채널 세션의 번호를 받는다 */
export function CoordinatorIdle(props: PaneProps)
{
    const router = useRouter();
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);

    return (
        <div className="flex h-full min-h-0 flex-col">
            {props.header}
            <StagePane>
                <div className="flex-1">
                    {props.intro}
                    {props.cards.list.length === 0 ? null : <div className="mx-auto w-full max-w-3xl px-4 pt-4"><TaskCardLines cards={props.cards.list} names={props.cards.names} onOpen={props.cards.onOpen} /></div>}
                </div>
            </StagePane>
            {props.viewOnly ? <ViewOnlyDock /> : <Dock projectId={props.projectId} coordinator={props.coordinator} busy={false} sessionId={undefined} excerpts={excerpts} onExcerptsChange={setExcerpts} onSent={() => startTransition(() => router.refresh())} />}
        </div>
    );
}
