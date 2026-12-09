"use client";

import { startTransition, useState } from "react";
import Link from "next/link";

import { ChatSplit } from "@os-playground/blocks/chat-shell";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Folder, Kanban, LayoutGrid, MoreHorizontal, Settings } from "@os-playground/ui/icons";

import { WidgetStage } from "@/components/apps/WidgetStage";
import { ChannelMark } from "@/components/channel/ChannelMark";
import { useChannelLive } from "@/components/channel/useChannelLive";
import { RightPanels, type PanelSpec } from "@/components/panels/RightPanels";
import { BoardPanel } from "@/components/project/BoardPanel";
import { CoordinatorIdle, CoordinatorSession } from "@/components/project/CoordinatorPane";
import { ProjectSessionOpen, ProjectSessionTitle, ProjectSessionView } from "@/components/project/ProjectSessionView";
import { ProjectAgentsPanel } from "@/components/project/ProjectAgentsPanel";
import { ProjectAppsPanel } from "@/components/project/ProjectAppsPanel";
import { ProjectDriveLink, ProjectDrivePanel } from "@/components/project/ProjectDrivePanel";
import { ProjectSessionsPanel } from "@/components/project/ProjectSessionsPanel";
import { TaskSessionBody, TaskThreadBody, TaskThreadTitle, TaskThreadTools } from "@/components/project/TaskThread";
import { PendingLines } from "@/components/screen/Pending";
import { useUrlParams } from "@/components/screen/useUrlParams";
import type { InstanceChoice } from "@/lib/agentsApi";
import { isUnfinished, taskOfThread } from "@/lib/board";
import type { ChannelFeed } from "@/lib/channelApi";
import { paths } from "@/lib/paths";
import { projectAgents } from "@/lib/projectAgents";
import { projectSessionGroups } from "@/lib/projectSessions";
import { tabChange, TASK_PARAM, type ProjectTab } from "@/lib/projectTabs";
import type { Staffing } from "@/lib/projectApi";

import { pinProjectAction } from "../../_lib/channelActions";
import type { ChannelView, ProjectHeader } from "../../_lib/loadChannel";
import type { ProjectTabValues } from "../_lib/loadProjectTab";

import { ProjectSettingsPanel } from "./ProjectSettingsPanel";

/**
 * 프로젝트 화면(2026-11-17). 가운데는 프로젝트 코디네이터의 세션(`CoordinatorSession`), 오른쪽은 사이드 패널의 탭이다. 디자인 캔버스 「우리 조합」의
 * A 프레임 모양이다. 오른쪽 탭은 머리 툴바에 「세션 · 보드 · 에이전트 · 드라이브 · 앱 · 설정」 순서로 선다(2026-11-18, 보드는 2026-11-23, `lib/projectTabs.ts`).
 * 옛 채널 화면(「채널로 보기」 `?view=channel`)과 ⋯ 메뉴의 「프로젝트 설정」 · 「연결」 창은 이 탭들로 옮기고 걷었다. ⋯ 메뉴에는 고정만 남는다.
 * ⚠ 「보드」 탭(2026-11-23, 보드 4단계)은 옛 채널 화면 「계획」의 자리다. 작업 트리(`BoardPanel`)가 서고 줄을 누르면 같은 오른쪽 칸이 그 작업의 스레드 패널이 되며
 *   (`TaskThreadBody`: 작업 머리 + 작업 스레드의 대화나 작업의 내용) 주소에 `?tab=board&task=` 가 선다. 「세션」 탭에서 연 세션이 작업 스레드여도 같은 작업 머리가 선다.
 *   뿌리 작업의 한 줄 카드는 가운데 대화의 그 때에 선다(`CoordinatorPane`). 보드의 값은 채널과 함께 읽고(`loadChannel`) 같은 신호로 따라온다.
 * ⚠ 탭은 화면의 상태다. 서버가 따로 읽을 것이 있는 탭만 주소(`?tab=`)에 두고, 주소가 파일을 가리키면(`?file=`) 「드라이브」로 연다(`initialTab`).
 * ⚠ 코디네이터는 늘 하모니다(2026-11-17). 「에이전트」 탭에서 더한 에이전트에게 하모니가 일을 맡기고, 그 에이전트의 세션이 「세션」 탭에 선다.
 *   프로젝트에 사람이 들어오는 길은 걷을 것이라 머리에 참여자 배지를 두지 않는다.
 *
 * ⚠ 「세션」 탭은 채널 본문의 스레드를 상태별로 묶는다(`projectSessionGroups`). 줄을 누르면 오른쪽 칸이 그 세션의 대화가 되고 주소에 `?session=` 이 선다.
 *   열고 닫힘은 화면의 상태가 정하고, 주소는 서버를 다시 부르지 않고 따라 바꾼다(`useUrlParams` 의 `load: false`).
 * ⚠ 프로젝트는 만든 사람만 다룬다(2026-11-18). 다른 조직원(`feed.member` 가 거짓)은 가운데와 오른쪽 세션 모두 보기만 한다(`viewOnly`).
 * ⚠ 바뀌었다는 신호는 채널 화면과 같은 길(`useChannelLive`)이다. 스레드가 서거나 상태가 바뀌면 서버가 다시 그려 묶음이 따라온다.
 */
function Header({ id, feed, header, tab, waiting, total, open, agentCount, onTab }: {
    readonly id: string;
    readonly feed: ChannelFeed;
    readonly header: ProjectHeader | undefined;
    /** 오른쪽에 연 탭. 닫았으면 없다 */
    readonly tab: ProjectTab | undefined;
    readonly waiting: number;
    readonly total: number;
    /** 보드에서 끝나지 않은 작업 수 */
    readonly open: number;
    readonly agentCount: number;
    readonly onTab: (tab: ProjectTab) => void;
})
{
    const pin = (pinned: boolean): void => startTransition(async () => void (await pinProjectAction(id, pinned)));

    return (
        <div data-slot="project-header" className="flex h-12 min-w-0 shrink-0 items-center gap-2 px-3">
            <h1 className="flex min-w-0 items-center gap-1.5 text-[length:var(--ui-text-sm)] font-medium text-card-foreground">
                <ChannelMark visibility={feed.visibility} className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{feed.name}</span>
            </h1>
            {feed.coordinator === undefined ? null : <span className="shrink-0 text-[length:var(--ui-text-xs)] text-muted-foreground">{feed.coordinator.name} · 코디네이터</span>}
            <div role="toolbar" aria-label="사이드 패널" className="ml-auto flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="sm" aria-pressed={tab === "sessions"} className="aria-pressed:bg-secondary" onClick={() => onTab("sessions")}>
                    세션 <span className="font-semibold tabular-nums">{total}</span>
                    {waiting > 0 ? <span role="img" aria-label={`내 답변을 기다리는 세션 ${waiting}개`} className="size-1.5 rounded-full bg-[var(--chart-3)]" /> : null}
                </Button>
                <Button variant="ghost" size="sm" aria-pressed={tab === "board"} className="aria-pressed:bg-secondary" onClick={() => onTab("board")}>
                    <Kanban aria-hidden />보드 <span className="font-semibold tabular-nums">{open}</span>
                </Button>
                <Button variant="ghost" size="sm" aria-pressed={tab === "agents"} className="aria-pressed:bg-secondary" onClick={() => onTab("agents")}>
                    에이전트 <span className="font-semibold tabular-nums">{agentCount}</span>
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="드라이브" title="드라이브" aria-pressed={tab === "drive"} className="aria-pressed:bg-secondary" onClick={() => onTab("drive")}>
                    <Folder aria-hidden />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="앱" title="앱" aria-pressed={tab === "apps"} className="aria-pressed:bg-secondary" onClick={() => onTab("apps")}>
                    <LayoutGrid aria-hidden />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="설정" title="설정" aria-pressed={tab === "settings"} className="aria-pressed:bg-secondary" onClick={() => onTab("settings")}>
                    <Settings aria-hidden />
                </Button>
                {/* ⚠ 고정은 프로젝트의 값이라 모두의 사이드바를 바꾼다. 만든 사람에게만 메뉴를 세운다(2026-12-07, 커널 `updateProject` 가 지킨다) */}
                {header === undefined || !feed.member
                    ? null
                    : (
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="프로젝트 메뉴" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="min-w-40">
                                <DropdownMenuItem onClick={() => pin(!header.pinned)}>{header.pinned ? "고정 풀기" : "고정하기"}</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
            </div>
        </div>
    );
}

function Intro({ feed }: { readonly feed: ChannelFeed })
{
    return (
        <section aria-label="코디네이터 소개" className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pt-10">
            <h2 className="text-[length:var(--ui-text-xl)] font-semibold text-card-foreground">{feed.name}</h2>
            <p className="text-muted-foreground">
                {feed.coordinator === undefined
                    ? "이 프로젝트에는 코디네이터가 없어요."
                    : `${feed.coordinator.name}에게 일을 맡기면 프로젝트의 에이전트에게 나눠 세션을 열어요. 그 세션은 오른쪽 「세션」 탭에 서요.`}
            </p>
        </section>
    );
}

export function ProjectWorkspace({ id, view, header, staffing, choices, tabs, session, task, initial }: {
    readonly id: string;
    readonly view: ChannelView;
    readonly header: ProjectHeader | undefined;
    readonly staffing: Staffing | undefined;
    /** 「에이전트 추가」가 고를 조직의 고용한 에이전트. 서버가 읽어 넘긴다 */
    readonly choices: ReadonlyArray<InstanceChoice>;
    /** 주소의 서버 탭(`?tab=`)이 읽은 값. 연 탭의 것만 있다 */
    readonly tabs: ProjectTabValues;
    /** 주소(`?session=`)가 가리키는 오른쪽에 연 세션 */
    readonly session: string | undefined;
    /** 주소(`?task=`)가 가리키는 보드 탭에 연 작업 */
    readonly task: string | undefined;
    /** 처음 연 탭. 페이지가 주소로 정한다(`initialTab`) */
    readonly initial: ProjectTab;
})
{
    useChannelLive("project", id, view.digest);

    const setParams = useUrlParams();
    const [tab, setTab] = useState<ProjectTab | undefined>(initial);
    const [opened, setOpened] = useState<string | undefined>(session);
    const [openedTask, setOpenedTask] = useState<string | undefined>(task);

    if (!view.feed.ok)
    {
        return view.feed.status === 404
            ? <EmptyState className="h-full" title="프로젝트가 없어요" description="삭제됐거나 볼 수 없는 프로젝트예요." action={<Button nativeButton={false} render={<Link href={paths.projects()} />}>프로젝트 목록 보기</Button>} />
            : <EmptyState className="h-full" title="프로젝트를 불러오지 못했어요" description="잠시 뒤에 다시 열어 주세요." />;
    }

    const feed = view.feed.value;
    // ⚠ 프로젝트 채널의 `member` 는 만든 사람에게만 참이다(커널의 `channelStanding`)
    const viewOnly = !feed.member;
    const groups = projectSessionGroups(feed.posts);
    const all = [...groups.waiting, ...groups.running, ...groups.idle, ...groups.done];
    const total = all.length;
    const shown = opened === undefined ? undefined : all.find((row) => row.sessionId === opened) ?? { sessionId: opened, title: "세션", threadId: undefined, agent: undefined, state: undefined };
    const open = (sessionId: string | undefined): void =>
    {
        setOpened(sessionId);
        setParams({ session: sessionId }, { load: false });
    };
    const board = view.board;
    const shownTask = board.tasks.find((each) => each.id === openedTask);
    const openTask = (taskId: string | undefined): void =>
    {
        setTab("board");
        setOpenedTask(taskId);
        setParams({ tab: "board", [TASK_PARAM]: taskId }, { load: false });
    };
    const sessionTask = taskOfThread(board.tasks, shown?.threadId);

    const agents = staffing === undefined ? { coordinator: undefined, members: [], addable: [] } : projectAgents(staffing, choices);
    const sessionsPanel: PanelSpec = shown === undefined
        ? { key: "sessions", title: "세션", body: <ProjectSessionsPanel groups={groups} onOpen={open} /> }
        : {
            key: "sessions",
            label: shown.title,
            title: <ProjectSessionTitle title={shown.title} onBack={() => open(undefined)} />,
            // ⚠ 작업 스레드면 스레드의 「완료하기」 대신 작업 머리의 「완료하기」가 선다
            tools: <ProjectSessionOpen sessionId={shown.sessionId} threadId={sessionTask === undefined ? shown.threadId : undefined} done={shown.state === "done"} viewOnly={viewOnly} />,
            body: sessionTask === undefined
                ? <ProjectSessionView key={shown.sessionId} sessionId={shown.sessionId} threadId={shown.threadId} agent={shown.agent} viewOnly={viewOnly} />
                : <TaskSessionBody key={sessionTask.id} projectId={id} task={sessionTask} board={board}><ProjectSessionView key={shown.sessionId} sessionId={shown.sessionId} threadId={shown.threadId} agent={shown.agent} viewOnly={viewOnly} /></TaskSessionBody>,
        };
    const candidates = feed.roster.filter((member) => member.instanceId !== feed.coordinator?.instanceId);
    const boardPanel: PanelSpec = shownTask === undefined
        ? { key: "board", title: "보드", body: <BoardPanel projectId={id} tasks={board.tasks} names={board.names} editable={board.editable} agents={candidates} opened={openedTask} onOpen={openTask} /> }
        : {
            key: "board",
            label: shownTask.title,
            title: <TaskThreadTitle title={shownTask.title} onBack={() => openTask(undefined)} />,
            tools: <TaskThreadTools task={shownTask} posts={feed.posts} />,
            body: <TaskThreadBody key={shownTask.id} projectId={id} task={shownTask} board={board} posts={feed.posts} viewOnly={viewOnly} onOpen={openTask} />,
        };
    const panels: Record<ProjectTab, PanelSpec> = {
        sessions: sessionsPanel,
        board: boardPanel,
        agents: { key: "agents", title: "에이전트", body: <ProjectAgentsPanel projectId={id} agents={agents} viewOnly={viewOnly} /> },
        drive: { key: "drive", title: "드라이브", tools: <ProjectDriveLink projectId={id} />, body: <ProjectDrivePanel projectId={id} view={view} /> },
        apps: { key: "apps", title: "앱", body: <ProjectAppsPanel projectId={id} values={tabs.apps} viewOnly={viewOnly} /> },
        settings: { key: "settings", title: "설정", body: <ProjectSettingsPanel projectId={id} values={tabs.settings} /> },
    };
    /** 탭을 바꾸거나 닫는다. 서버가 읽을 탭이면 주소를 옮겨 그 값을 읽고, 아니면 주소에서 걷기만 한다 */
    const choose = (next: ProjectTab | undefined): void =>
    {
        const change = tabChange(next);

        setTab(next);
        // ⚠ 보드 밖으로 옮기면 연 작업도 걷는다(주소의 `?task=` 도 `tabChange` 가 걷는다)
        setOpenedTask(next === "board" ? openedTask : undefined);
        setParams(change.changes, { load: change.load });
    };

    const head = (
        <Header
            id={id}
            feed={feed}
            header={header}
            tab={tab}
            waiting={groups.waiting.length}
            total={total}
            open={board.tasks.filter(isUnfinished).length}
            agentCount={agents.members.length + (agents.coordinator === undefined ? 0 : 1)}
            onTab={(next) => choose(tab === next ? undefined : next)}
        />
    );
    const coordinator = feed.coordinator?.name;
    const channelSession = feed.channelSession?.sessionId;
    const cards = { list: board.cards, names: board.names, onOpen: openTask };
    const pane = channelSession === undefined
        ? <CoordinatorIdle projectId={id} coordinator={coordinator} header={head} intro={<Intro feed={feed} />} viewOnly={viewOnly} cards={cards} />
        : <CoordinatorSession key={channelSession} sessionId={channelSession} startedAt={feed.channelSession?.startedAt} projectId={id} coordinator={coordinator} header={head} intro={<Intro feed={feed} />} viewOnly={viewOnly} cards={cards} />;

    return (
        <WidgetStage {...(channelSession === undefined ? {} : { sessionId: channelSession })}>
            <ChatSplit pane={pane} {...(tab === undefined ? {} : { side: <RightPanels panels={[panels[tab]]} onClose={() => choose(undefined)} />, defaultWidth: 520 })} />
        </WidgetStage>
    );
}

/**
 * 주소의 번호를 기다리는 동안의 프로젝트 화면. 같은 머리 · 탭 툴바 · 오른쪽 「세션」 칸이 서고, 이름과 값 자리만 막대로 선다.
 * ⚠ 단추는 서 있되 누를 수 없다. 프로젝트를 아직 몰라 열 것이 없다.
 */
export function ProjectWorkspacePending()
{
    const head = (
        <div data-slot="project-header" className="flex h-12 min-w-0 shrink-0 items-center gap-2 px-3">
            <h1 className="flex min-w-0 items-center gap-1.5 text-[length:var(--ui-text-sm)] font-medium text-card-foreground"><PendingText length={8} /></h1>
            <div role="toolbar" aria-label="사이드 패널" className="ml-auto flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="sm" disabled aria-pressed className="aria-pressed:bg-secondary">세션 <PendingText length={1} /></Button>
                <Button variant="ghost" size="sm" disabled><Kanban aria-hidden />보드 <PendingText length={1} /></Button>
                <Button variant="ghost" size="sm" disabled>에이전트 <PendingText length={1} /></Button>
                <Button variant="ghost" size="icon-sm" disabled aria-label="드라이브"><Folder aria-hidden /></Button>
                <Button variant="ghost" size="icon-sm" disabled aria-label="앱"><LayoutGrid aria-hidden /></Button>
                <Button variant="ghost" size="icon-sm" disabled aria-label="설정"><Settings aria-hidden /></Button>
                <Button variant="ghost" size="icon-sm" disabled aria-label="프로젝트 메뉴"><MoreHorizontal aria-hidden /></Button>
            </div>
        </div>
    );

    return (
        <ChatSplit
            defaultWidth={520}
            pane={<div className="flex h-full min-h-0 flex-col">{head}</div>}
            side={(
                <div data-slot="right-panels" className="flex h-full min-h-0 flex-col border-l border-border">
                    <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h2 className="font-medium">세션</h2></header>
                    <div className="px-4 py-3"><PendingLines lines={4} /></div>
                </div>
            )}
        />
    );
}
