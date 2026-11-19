"use client";

import { startTransition, useEffect, useMemo, useOptimistic, useState } from "react";
import { useRouter } from "next/navigation";

import { ChatSplit } from "@os-playground/blocks/chat-shell";
import { ConversationSkeleton } from "@os-playground/blocks/conversation";
import { Button } from "@os-playground/ui/components/button";
import { backgroundRows, fold, isBusy, threadDone, type Answers, type Decision, type TurnOptions } from "@os-playground/session";

import { answerPermissionAction, answerQuestionAction, archiveSessionAction, deleteSessionAction, interruptAction, removeQueuedAction, renameSessionAction, sendQueuedNowAction, stopTaskAction } from "@/app/(app)/_lib/sessionActions";
import { AppPanelTitle, AppPanelTools } from "@/components/apps/AppWidget";
import { WIDGET_LABELS } from "@/components/apps/labels";
import { StageDock, StagePane, StagePanelSlot } from "@/components/apps/StageParts";
import { DmHeaderExtra, ThreadPanel, useStartThread } from "@/components/dm/DmThreads";
import { WidgetStage, type StagePanel } from "@/components/apps/WidgetStage";
import { ViewOnlyNote } from "@/components/channel/ViewOnlyNote";
import { Composer } from "@/components/composer/Composer";
import { useToggles } from "@/components/composer/useToggles";
import { BackgroundPanel, ClearDoneButton } from "@/components/panels/BackgroundPanel";
import { BrowserPanel } from "@/components/panels/BrowserPanel";
import { ChangesPanel } from "@/components/panels/ChangesPanel";
import { FilesPanel } from "@/components/panels/FilesPanel";
import { InfoPanel } from "@/components/panels/InfoPanel";
import { PlanPanel } from "@/components/panels/PlanPanel";
import { RightPanels, type PanelSpec } from "@/components/panels/RightPanels";
import { SubagentPage, SubagentTitle } from "@/components/panels/SubagentPage";
import { SessionHeader, type PanelKey } from "@/components/session/SessionHeader";
import { inTransition } from "@/components/session/inTransition";
import { sendDraft } from "@/components/session/sendDraft";
import { DEFAULT_OPTIONS, storedOptions, storeOptions } from "@/components/session/turnOptions";
import { useServerRefresh } from "@/components/session/useServerRefresh";
import { Transcript } from "@/components/transcript/Transcript";
import { lockAnswer, settleAnswer, type AnswerLocks } from "@/lib/answers";
import { backgroundChip } from "@/lib/background";
import { changesTurnOf } from "@/lib/changesTurn";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { serverDrawnSignal } from "@/lib/sessionRefresh";
import { instanceNote } from "@/lib/sessionSummary";
import { useSessionEvents } from "@/lib/useSessionEvents";
import { useViewer } from "@/lib/useViewer";

import type { SessionPage } from "../_lib/loadSession";
import { EventLog } from "./EventLog";

/**
 * 세션 하나. 실물 클로드 코드 앱의 세션 화면을 따른다: 머리 · 대화 · 입력칸, 그리고 오른쪽의 세션 레일이나 나뉘어 서는 사이드 패널들.
 *
 * ⚠ 오른쪽에는 연 사이드 패널이 없으면 세션 레일(「세션 정보」)이 서고, 사이드 패널을 하나라도 열면 사이드 패널들이 그 자리를 갖는다. 마지막 사이드 패널을
 *    닫으면 레일이 돌아온다. 머리의 「세션 정보」를 눌러 레일을 끄면 사이드 패널을 닫아도 오른쪽이 빈다.
 * ⚠ 레일과 사이드 패널은 `ChatSplit` 의 같은 칸에 번갈아 선다. 칸이 그대로 남아 있어 둘이 바뀌어도 대화와 입력칸이 다시 서지 않는다.
 * ⚠ 앱 화면의 무대(`WidgetStage`)는 `ChatSplit` 전체를 감싼다. 크게 본 앱 화면이 머리 · 대화 · 사이드 패널을 함께 덮고, 입력칸(`StageDock`)만
 *    그 위로 떠오른다. 작은 창은 대화 칸(`StagePane`)의 오른쪽 아래에 선다.
 * ⚠ 이벤트를 받아 `fold` 로 접고 그 상태만 그린다. 세션의 규칙은 `packages/session` 에 있다.
 * ⚠ 실행되는 동안 보낸 메시지는 대기열에 선다. 대기열의 말은 「지금 보내기」로 바로 보내거나 제거할 수 있다.
 * ⚠ 답의 글을 선택해 「답글」을 누르면 입력칸에 발췌로 붙는다. 보낼 때 그 발췌가 함께 간다.
 * ⚠ 백그라운드 작업 사이드 패널에서 하위 에이전트 줄을 누르면 사이드 패널 안에서 그 에이전트의 페이지로 한 겹 들어간다. 어느 에이전트인지는
 *    세션 번호와 함께 들고 있어서 다른 세션을 열면 목록으로 돌아가고, 사이드 패널을 닫아도 목록으로 돌아간다.
 */
export function SessionScreen({ page }: { readonly page: SessionPage })
{
    const { id, summary, memory, browser } = page;
    const { startedAt, environment, dmKind } = summary;
    const router = useRouter();
    const { events, lost } = useSessionEvents(id);
    const viewer = useViewer();
    const view = useMemo(() => fold(events.map((timed) => timed.event)), [events]);
    const [options, setOptions] = useState<TurnOptions>(storedOptions);
    const [touched, setTouched] = useState(false);
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);
    const [answering, setAnswering] = useState<AnswerLocks>(new Set());
    const [failure, setFailure] = useState<string | null>(null);

    const [open, setOpen] = useState<ReadonlySet<PanelKey>>(new Set());
    const [rail, setRail] = useState(true);
    const [cleared, setCleared] = useState<ReadonlySet<string>>(new Set());
    const [focus, setFocus] = useState<string | null>(null);
    const [changesTurn, setChangesTurn] = useState<string | null>(null);
    const [openFile, setOpenFile] = useState<string | null>(null);
    // ⚠ 제목은 서버가 그린다. 이름을 바꾸면 먼저 그리고(`useOptimistic`), 액션이 `refresh()` 로 서버가 새 제목을 그릴 때까지 선다
    const [title, setTitle] = useOptimistic(summary.title);
    const [layer, setLayer] = useState<{ readonly session: string; readonly agent: string } | null>(null);
    // 사이드 패널에 선 앱 화면. 무대가 알리고, 사이드 패널의 닫기는 그 화면을 대화로 실행한다
    const [appPanel, setAppPanel] = useState<StagePanel | null>(null);
    // ⚠ 인스턴스의 메모리 · DM 의 스레드 목록 · 멘션 · 「+」 메뉴는 서버가 읽어 넘긴다(`page`). 멘션과 「+」 메뉴는 DM 과 DM 스레드에서만 선다(2026-11-11)
    const { threads, mentions: mentionCandidates } = page;
    const instance = summary.instanceId === undefined ? null : { id: summary.instanceId, name: memory?.instance.name, note: instanceNote(memory?.instance.name, summary.agentVersion) };
    const toggles = useToggles(page.toggles);
    const starter = useStartThread(id);
    const busy = isBusy(view);

    useEffect(() =>
    {
        if (!touched && view.lastOptions !== undefined)
        {
            setOptions((current) => ({ ...current, ...view.lastOptions }));
        }
    }, [touched, view.lastOptions]);

    // ⚠ 서버가 그린 값(메모리 · 스레드 목록)은 턴이 끝나거나 스레드가 바뀔 때 서버가 다시 읽는다. 대화는 이벤트가 그린다(`lib/sessionRefresh.ts`)
    useServerRefresh(serverDrawnSignal(events.map((timed) => timed.event)), instance !== null || dmKind.kind === "dm");

    const lastSaidAt = [...events].reverse().find((timed) => timed.event.kind === "user.said")?.at;
    const lastAt = events.at(-1)?.at;
    const [runningSince, setRunningSince] = useState<number | undefined>(undefined);

    // ⚠ 실행 중 표시의 시작 시각은 이 브라우저의 시계로 고친다. 이벤트의 `at` 은 서버가 세션을 연 때부터 잰 ms 다
    useEffect(() =>
    {
        setRunningSince(lastSaidAt === undefined ? undefined : Date.now() - ((lastAt ?? lastSaidAt) - lastSaidAt));
    }, [lastSaidAt]);
    const shownChanges = changesTurnOf(view.turns, changesTurn);
    const background = useMemo(() => backgroundRows(events), [events]);
    const done = background.done.filter((row) => !cleared.has(row.id));
    const agentId = layer !== null && layer.session === id ? layer.agent : null;
    const agentRow = agentId === null ? undefined : [...background.running, ...background.done].find((row) => row.kind === "agent" && row.id === agentId);
    const chip = backgroundChip(background, lastSaidAt);
    const usageAt = [...events].reverse().find((timed) => timed.event.kind === "context.usage")?.at;

    const toggle = (panel: PanelKey): void =>
    {
        // 백그라운드 작업 사이드 패널을 닫으면 들어가 있던 에이전트의 페이지에서도 나온다. 다시 열면 목록부터 보인다
        if (panel === "background" && open.has(panel))
        {
            setLayer(null);
        }

        // 머리의 단추로 연 변경 사항은 마지막 턴을 보인다
        if (panel === "changes")
        {
            setChangesTurn(null);
        }

        setOpen((current) =>
        {
            const next = new Set(current);

            if (next.has(panel))
            {
                next.delete(panel);
            }
            else
            {
                next.add(panel);
            }

            return next;
        });
    };

    const show = (panel: PanelKey): void => setOpen((current) => new Set([...current, panel]));

    // ⚠ 답을 넘긴 카드는 이벤트가 거둘 때까지 잠가 둔다. 응답이 이벤트보다 먼저 와도 같은 카드에 두 번 답하지 않는다(`answers.ts`)
    const rename = (name: string): Promise<boolean> =>
        inTransition(async () =>
        {
            setTitle(name.trim());

            return (await renameSessionAction(id, name)).ok;
        });
    // ⚠ 보관 · 삭제는 세션 목록으로 옮겨 가므로 다시 그리지 않는다. 사이드바 목록은 셸의 「바뀌었음」 신호가 맞춘다
    const leave = (run: () => Promise<Sent<unknown>>): void =>
        startTransition(async () =>
        {
            await run();
            router.push(paths.sessions());
        });

    const answer = (requestId: string, decision: Decision): void =>
    {
        const locked = lockAnswer(answering, requestId);

        if (locked === undefined)
        {
            return;
        }

        setAnswering(locked);
        startTransition(async () =>
        {
            const sent = await answerPermissionAction(id, requestId, decision);

            setAnswering((current) => settleAnswer(current, requestId, sent.ok));
            setFailure(sent.ok ? null : "답을 넘기지 못했어요. 이미 답한 질문일 수 있어요.");
        });
    };

    const answerQuestion = (requestId: string, answers: Answers | undefined): void =>
    {
        const locked = lockAnswer(answering, requestId);

        if (locked === undefined)
        {
            return;
        }

        setAnswering(locked);
        startTransition(async () =>
        {
            const sent = await answerQuestionAction(id, requestId, answers);

            setAnswering((current) => settleAnswer(current, requestId, sent.ok));
            setFailure(sent.ok ? null : "답을 넘기지 못했어요. 이미 답한 질문일 수 있어요.");
        });
    };

    const panels: ReadonlyArray<PanelSpec> = [
        ...(appPanel === null ? [] : [{ key: "app", title: <AppPanelTitle fallback={WIDGET_LABELS.panel.title} />, label: WIDGET_LABELS.panel.label, tools: <AppPanelTools />, body: <StagePanelSlot />, maximizable: false }]),
        ...(open.has("changes") ? [{ key: "changes", title: "변경 사항", body: <ChangesPanel files={shownChanges?.files ?? []} patch={shownChanges?.patch ?? ""} focus={focus} /> }] : []),
        ...(open.has("files") ? [{ key: "files", title: "파일", body: <FilesPanel sessionId={id} openPath={openFile} onOpen={setOpenFile} /> }] : []),
        ...(open.has("browser") ? [{ key: "browser", title: "브라우저", body: <BrowserPanel sessionId={id} /> }] : []),
        ...(open.has("background")
            ? [agentRow === undefined
                ? {
                    key: "background",
                    title: "백그라운드 작업",
                    tools: <ClearDoneButton disabled={done.length === 0} onClear={() => setCleared((current) => new Set([...current, ...done.map((row) => row.id)]))} />,
                    body: (
                        <BackgroundPanel
                            running={background.running}
                            done={done}
                            {...(startedAt === undefined ? {} : { origin: startedAt })}
                            {...(summary.viewOnly ? {} : { onStop: (taskId: string) => inTransition(async () => (await stopTaskAction(id, taskId)).ok) })}
                            onOpenAgent={(agent) => setLayer({ session: id, agent })}
                        />
                    ),
                }
                : {
                    key: "background",
                    label: "백그라운드 작업",
                    title: <SubagentTitle label={agentRow.label} onBack={() => setLayer(null)} />,
                    body: <SubagentPage events={events} row={agentRow} />,
                }]
            : []),
        ...(open.has("plan") ? [{ key: "plan", title: "계획", body: <PlanPanel todos={view.todos} /> }] : []),
        ...(open.has("threads") ? [{ key: "threads", title: "스레드", body: <ThreadPanel threads={threads} /> }] : []),
        ...(open.has("events") ? [{ key: "events", title: `이벤트 ${events.length}`, body: <div className="px-3"><EventLog events={events} /></div> }] : []),
    ];

    const railShown = rail && panels.length === 0;
    const toggleRail = (): void =>
    {
        // 사이드 패널에 가려 레일이 보이지 않을 때 누르면 사이드 패널을 닫고 레일을 다시 세운다
        if (railShown)
        {
            setRail(false);
        }
        else
        {
            setRail(true);
            setOpen(new Set());
            setLayer(null);
        }
    };
    const side = panels.length > 0
        ? { side: <RightPanels panels={panels} onClose={(key) => (key === "app" ? appPanel?.close() : toggle(key as PanelKey))} />, defaultWidth: 520 }
        : railShown
            ? {
                side: (
                    <InfoPanel
                        view={view}
                        {...(memory === undefined ? {} : { memory })}
                        {...(environment === undefined ? {} : { environment })}
                        {...(startedAt === undefined || usageAt === undefined ? {} : { contextUpdatedAt: startedAt + usageAt })}
                        onOpenFile={(path) =>
                        {
                            setOpenFile(path);
                            show("files");
                        }}
                    />
                ),
                defaultWidth: 400,
            }
            : {};

    const first = view.turns.find((turn) => turn.kind === "said");
    const problem = lost ? "세션을 찾을 수 없어요. 하모니에게 메시지를 보내 주세요." : (view.error ?? failure);

    const pane = (
        <div className="flex h-full min-h-0 flex-col">
            <SessionHeader
                title={title ?? first?.text ?? "세션"}
                pending={title === null && events.length === 0 && !lost}
                {...(instance === null ? {} : { note: instance.note })}
                open={open}
                rail={railShown}
                backgroundCount={background.running.length}
                browser={browser}
                onToggle={toggle}
                onToggleRail={toggleRail}
                onRename={rename}
                onArchive={() => leave(() => archiveSessionAction(id))}
                onDelete={() => leave(() => deleteSessionAction(id))}
                viewOnly={summary.viewOnly}
                extra={<DmHeaderExtra kind={dmKind} threadId={id} threadCount={threads.length} threadsOpen={open.has("threads")} done={threadDone(events.map((timed) => timed.event))} onToggleThreads={() => toggle("threads")} />}
            />
            <StagePane>
                {events.length === 0 && !lost
                    ? <TranscriptPending />
                    : (
                    <Transcript
                        view={view}
                        {...(dmKind.kind === "dm" ? { dm: { threads, startThread: starter.start } } : {})}
                        {...(viewer === undefined ? {} : { viewer })}
                        viewOnly={summary.viewOnly}
                        {...(busy && runningSince !== undefined ? { runningSince } : {})}
                        {...(chip === undefined ? {} : { background: chip })}
                        actions={{
                            answer,
                            answerQuestion,
                            answering,
                            openChanges: (turnId, path) =>
                            {
                                setChangesTurn(turnId);
                                setFocus(path ?? null);
                                show("changes");
                            },
                            sendNow: (queueId) => startTransition(async () => void (await sendQueuedNowAction(id, queueId))),
                            removeQueued: (queueId) => startTransition(async () => void (await removeQueuedAction(id, queueId))),
                            reply: (excerpt) => setExcerpts((current) => [...current, excerpt]),
                            sessionFile: (path) => paths.fileRawApi(id, path),
                            openBackground: () => show("background"),
                        }}
                    />
                    )}
            </StagePane>
            {starter.dialog}
            <StageDock className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pb-3">
                {problem === null ? null : <p role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{problem}</p>}
                {/* ⚠ 다른 사람이 만든 프로젝트의 세션은 보기만 한다(2026-11-18). 서버도 같은 규칙으로 막는다 */}
                {summary.viewOnly ? <ViewOnlyNote /> : <Composer
                    busy={busy}
                    options={options}
                    onOptionsChange={(next) =>
                    {
                        setTouched(true);
                        setOptions(next);
                        storeOptions(next);
                    }}
                    excerpts={excerpts}
                    onExcerptsChange={setExcerpts}
                    connectors={view.mcpServers}
                    {...(toggles === undefined ? {} : { toggles })}
                    {...(mentionCandidates === undefined ? {} : { mentionCandidates })}
                    {...(view.contextTokens === undefined ? {} : { contextTokens: view.contextTokens })}
                    onInterrupt={() => startTransition(async () => void (await interruptAction(id)))}
                    onSubmit={async (draft) =>
                    {
                        setFailure(null);

                        const result = await sendDraft(id, { text: draft.text, uploads: draft.uploads, excerpts, mentions: draft.mentions, options });

                        if (result === undefined)
                        {
                            setFailure("메시지를 보내지 못했어요. 다시 보내 주세요.");
                        }

                        return result !== undefined;
                    }}
                />}
            </StageDock>
        </div>
    );

    return (
        <WidgetStage sessionId={id} comments={page.comments} {...(instance?.name === undefined ? {} : { agent: { name: instance.name, busy } })} onPanelChange={setAppPanel}>
            <ChatSplit pane={pane} {...side} />
        </WidgetStage>
    );
}

/**
 * 이벤트가 오기 전의 대화 자리. `Transcript` 와 같은 폭 · 여백에 말풍선 막대가 서서, 이벤트가 오면 그 자리에 말이 들어선다.
 */
function TranscriptPending()
{
    return (
        <div className="relative flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-hidden">
                <div className="mx-auto w-full max-w-3xl px-4 py-6">
                    <ConversationSkeleton />
                </div>
            </div>
        </div>
    );
}

/**
 * 세션 화면이 서기 전(라우트의 `Suspense` 가 받는 얼굴). 머리 · 대화 · 입력칸이 실제 화면과 같은 자리에 서고 내용만 막대다.
 *
 * ⚠ 머리와 입력칸은 실제 조각을 그대로 세우고 `fieldset disabled` 로 막는다. 아직 어느 세션인지 모르는 동안 보낸 메시지는 갈 곳이 없다.
 */
export function SessionScreenPending()
{
    return (
        <ChatSplit
            pane={(
                <div className="flex h-full min-h-0 flex-col">
                    <fieldset disabled className="contents">
                        <SessionHeader
                            title=""
                            pending
                            open={NO_PANELS}
                            rail={false}
                            backgroundCount={0}
                            onToggle={ignore}
                            onToggleRail={ignore}
                            onRename={refuse}
                            onArchive={ignore}
                            onDelete={ignore}
                        />
                    </fieldset>
                    <TranscriptPending />
                    <fieldset disabled className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pb-3">
                        <Composer
                            busy={false}
                            options={DEFAULT_OPTIONS}
                            onOptionsChange={ignore}
                            excerpts={[]}
                            onExcerptsChange={ignore}
                            connectors={[]}
                            onSubmit={refuse}
                        />
                    </fieldset>
                </div>
            )}
        />
    );
}

const NO_PANELS: ReadonlySet<PanelKey> = new Set();

const ignore = (): void => undefined;

const refuse = async (): Promise<boolean> => false;
