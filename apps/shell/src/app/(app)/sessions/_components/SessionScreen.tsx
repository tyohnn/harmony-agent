"use client";

import { use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { ChatSplit } from "@os-playground/blocks/chat-shell";
import { ConversationSkeleton } from "@os-playground/blocks/conversation";
import { Button } from "@os-playground/ui/components/button";
import { backgroundRows, fold, isBusy, threadDone, type Answers, type Decision, type TurnOptions } from "@os-playground/session";

import { AppPanelTitle, AppPanelTools } from "@/components/apps/AppWidget";
import { WIDGET_LABELS } from "@/components/apps/labels";
import { StageDock, StagePane, StagePanelSlot } from "@/components/apps/StageParts";
import { DmHeaderExtra, ThreadPanel, useDmThreads, useStartThread } from "@/components/dm/DmThreads";
import { WidgetStage, type StagePanel } from "@/components/apps/WidgetStage";
import { Composer } from "@/components/composer/Composer";
import { useMentionCandidates } from "@/components/composer/useMentionCandidates";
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
import { DEFAULT_OPTIONS, storedOptions, storeOptions } from "@/components/session/turnOptions";
import { Transcript } from "@/components/transcript/Transcript";
import { instanceMemory } from "@/lib/agentsApi";
import { sessionEnvironmentOf, type SessionEnvironment } from "@/lib/environments";
import { lockAnswer, settleAnswer, type AnswerLocks } from "@/lib/answers";
import { backgroundChip } from "@/lib/background";
import { browserAvailable } from "@/lib/browserApi";
import { changesTurnOf } from "@/lib/changesTurn";
import { dmKindOf, type DmKind } from "@/lib/dmThreads";
import { paths } from "@/lib/paths";
import * as api from "@/lib/sessionApi";
import { useSessionEvents } from "@/lib/useSessionEvents";
import { useViewer } from "@/lib/useViewer";

import { EventLog } from "./EventLog";

/**
 * 세션 하나. 실물 클로드 코드 앱의 세션 화면을 따른다: 머리 · 대화 · 입력칸, 그리고 오른쪽의 세션 레일이나 나뉘어 서는 곁칸들.
 *
 * ⚠ 오른쪽에는 연 곁칸이 없으면 세션 레일(「세션 정보」)이 서고, 곁칸을 하나라도 열면 곁칸들이 그 자리를 갖는다. 마지막 곁칸을
 *    닫으면 레일이 돌아온다. 머리의 「세션 정보」를 눌러 레일을 끄면 곁칸을 닫아도 오른쪽이 빈다.
 * ⚠ 레일과 곁칸은 `ChatSplit` 의 같은 칸에 번갈아 선다. 칸이 그대로 남아 있어 둘이 바뀌어도 대화와 입력칸이 다시 서지 않는다.
 * ⚠ 앱 화면의 무대(`WidgetStage`)는 `ChatSplit` 전체를 감싼다. 크게 본 앱 화면이 머리 · 대화 · 곁칸을 함께 덮고, 입력칸(`StageDock`)만
 *    그 위로 떠오른다. 작은 창은 대화 칸(`StagePane`)의 오른쪽 아래에 선다.
 * ⚠ 사건을 받아 `fold` 로 접고 그 상태만 그린다. 세션의 규칙은 `packages/session` 에 있다.
 * ⚠ 도는 동안 보낸 말은 대기열에 선다. 대기열의 말은 「지금 보내기」로 바로 보내거나 뺄 수 있다.
 * ⚠ 답의 글을 골라 「답글」을 누르면 입력칸에 발췌로 붙는다. 보낼 때 그 발췌가 함께 간다.
 * ⚠ 백그라운드 작업 곁칸에서 하위 에이전트 줄을 누르면 곁칸 안에서 그 에이전트의 페이지로 한 겹 들어간다. 어느 에이전트인지는
 *    세션 번호와 함께 들고 있어서 다른 세션을 열면 목록으로 돌아가고, 곁칸을 닫아도 목록으로 돌아간다.
 */
export function SessionScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const { events, lost } = useSessionEvents(id);
    const viewer = useViewer();
    const view = useMemo(() => fold(events.map((timed) => timed.event)), [events]);
    const [browser, setBrowser] = useState(false);
    const [options, setOptions] = useState<TurnOptions>(storedOptions);
    const [touched, setTouched] = useState(false);
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);
    const [answering, setAnswering] = useState<AnswerLocks>(new Set());
    const [failure, setFailure] = useState<string | null>(null);

    useEffect(() =>
    {
        let cancelled = false;

        void browserAvailable(id).then((available) =>
        {
            if (!cancelled)
            {
                setBrowser(available);
            }
        });

        return () =>
        {
            cancelled = true;
        };
    }, [id]);
    const [open, setOpen] = useState<ReadonlySet<PanelKey>>(new Set());
    const [rail, setRail] = useState(true);
    const [cleared, setCleared] = useState<ReadonlySet<string>>(new Set());
    const [startedAt, setStartedAt] = useState<number | undefined>(undefined);
    const [focus, setFocus] = useState<string | null>(null);
    const [changesTurn, setChangesTurn] = useState<string | null>(null);
    const [openFile, setOpenFile] = useState<string | null>(null);
    const [title, setTitle] = useState<string | null>(null);
    const [instance, setInstance] = useState<{ readonly id: string; readonly name: string | undefined; readonly note: string } | null>(null);
    const [environment, setEnvironment] = useState<SessionEnvironment | undefined>(undefined);
    const [layer, setLayer] = useState<{ readonly session: string; readonly agent: string } | null>(null);
    const [dmKind, setDmKind] = useState<DmKind>({ kind: "none" });
    // 곁칸에 선 앱 화면. 무대가 알리고, 곁칸의 닫기는 그 화면을 대화로 돌린다
    const [appPanel, setAppPanel] = useState<StagePanel | null>(null);
    const threads = useDmThreads(id, dmKind.kind === "dm", events.length);
    // ⚠ 멘션은 DM 과 DM 스레드에서만 싣는다(커널의 `mention-context.ts`). 다른 세션의 입력칸은 `@` 를 찾지 않는다
    const mentionCandidates = useMentionCandidates(dmKind.kind !== "none", instance?.id);
    // ⚠ 「+」 메뉴의 커넥터 · 스킬 켜고 끄기도 DM 과 DM 스레드에서만 선다. 후보는 그 배포와의 DM 이 싣는 것이다(2026-11-11)
    const toggles = useToggles(dmKind.kind !== "none" && instance !== null, instance?.id);
    const starter = useStartThread(id);
    const busy = isBusy(view);

    useEffect(() =>
    {
        if (!touched && view.lastOptions !== undefined)
        {
            setOptions((current) => ({ ...current, ...view.lastOptions }));
        }
    }, [touched, view.lastOptions]);

    useEffect(() =>
    {
        void fetch(paths.sessionApi(id))
            .then(async (response) => (response.ok ? ((await response.json()) as unknown) : null))
            .then(async (body) =>
            {
                setTitle(typeof body === "object" && body !== null && "title" in body && typeof body.title === "string" ? body.title : null);

                const started = typeof body === "object" && body !== null && "startedAt" in body && typeof body.startedAt === "string" ? Date.parse(body.startedAt) : Number.NaN;

                setStartedAt(Number.isFinite(started) ? started : undefined);
                setEnvironment(sessionEnvironmentOf(body));
                setDmKind(dmKindOf(body));

                if (typeof body === "object" && body !== null && "instanceId" in body && typeof body.instanceId === "string")
                {
                    const version = "agentVersion" in body && typeof body.agentVersion === "number" ? ` · v${body.agentVersion}` : "";
                    const memory = await instanceMemory(body.instanceId);

                    setInstance({ id: body.instanceId, name: memory?.instance.name, note: `${memory?.instance.name ?? "에이전트"}${version}` });
                }
            })
            .catch(() => undefined);
    }, [id]);

    const lastSaidAt = [...events].reverse().find((timed) => timed.event.kind === "user.said")?.at;
    const lastAt = events.at(-1)?.at;
    const [runningSince, setRunningSince] = useState<number | undefined>(undefined);

    // ⚠ 도는 중 표시의 시작 시각은 이 브라우저의 시계로 고친다. 사건의 `at` 은 서버가 세션을 연 때부터 잰 ms 다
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
        // 백그라운드 작업 곁칸을 닫으면 들어가 있던 에이전트의 페이지에서도 나온다. 다시 열면 목록부터 보인다
        if (panel === "background" && open.has(panel))
        {
            setLayer(null);
        }

        // 머리의 단추로 연 변경 사항은 마지막 차례를 보인다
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

    // ⚠ 답을 넘긴 카드는 사건이 거둘 때까지 잠가 둔다. 응답이 사건보다 먼저 와도 같은 카드에 두 번 답하지 않는다(`answers.ts`)
    const answer = (requestId: string, decision: Decision): void =>
    {
        const locked = lockAnswer(answering, requestId);

        if (locked === undefined)
        {
            return;
        }

        setAnswering(locked);
        void api.answerPermission(id, requestId, decision).then((ok) =>
        {
            setAnswering((current) => settleAnswer(current, requestId, ok));
            setFailure(ok ? null : "답을 넘기지 못했어요. 이미 답한 물음일 수 있어요.");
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
        void api.answerQuestion(id, requestId, answers).then((ok) =>
        {
            setAnswering((current) => settleAnswer(current, requestId, ok));
            setFailure(ok ? null : "답을 넘기지 못했어요. 이미 답한 물음일 수 있어요.");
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
                            onStop={(taskId) => api.stopTask(id, taskId)}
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
        ...(open.has("events") ? [{ key: "events", title: `사건 ${events.length}`, body: <div className="px-3"><EventLog events={events} /></div> }] : []),
    ];

    const railShown = rail && panels.length === 0;
    const toggleRail = (): void =>
    {
        // 곁칸에 가려 레일이 보이지 않을 때 누르면 곁칸을 닫고 레일을 다시 세운다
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
                        {...(instance === null ? {} : { instanceId: instance.id })}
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
    const problem = lost ? "대화를 찾을 수 없어요. 하모니에게 말을 걸어 주세요." : (view.error ?? failure);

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
                onRename={async (name) =>
                {
                    const ok = await api.patchSession(id, { title: name });

                    if (ok)
                    {
                        setTitle(name.trim());
                    }

                    return ok;
                }}
                onArchive={() => void api.patchSession(id, { archived: true }).then(() => router.push(paths.sessions()))}
                onDelete={() => void api.deleteSession(id).then(() => router.push(paths.sessions()))}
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
                            sendNow: (queueId) => void api.sendQueuedNow(id, queueId),
                            removeQueued: (queueId) => void api.removeQueued(id, queueId),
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
                <Composer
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
                    onInterrupt={() => void api.interrupt(id)}
                    onSubmit={async (draft) =>
                    {
                        setFailure(null);

                        const result = await api.sendMessage(id, { text: draft.text, uploads: draft.uploads, excerpts, mentions: draft.mentions, options });

                        if (result === undefined)
                        {
                            setFailure("말을 보내지 못했어요. 다시 보내 주세요.");
                        }

                        return result !== undefined;
                    }}
                />
            </StageDock>
        </div>
    );

    return (
        <WidgetStage sessionId={id} {...(instance?.name === undefined ? {} : { agent: { name: instance.name, busy } })} onPanelChange={setAppPanel}>
            <ChatSplit pane={pane} {...side} />
        </WidgetStage>
    );
}

/**
 * 사건이 오기 전의 대화 자리. `Transcript` 와 같은 폭 · 여백에 말풍선 막대가 서서, 사건이 오면 그 자리에 말이 들어선다.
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
 * ⚠ 머리와 입력칸은 실제 조각을 그대로 세우고 `fieldset disabled` 로 막는다. 아직 어느 세션인지 모르는 동안 보낸 말은 갈 곳이 없다.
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
