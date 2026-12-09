"use client";

import type { ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { ArrowLeft } from "@os-playground/ui/icons";

import type { SessionLine } from "@/lib/channelApi";
import { taskPanel, type BoardTask } from "@/lib/board";

import { ProjectSessionOpen, ProjectSessionView } from "./ProjectSessionView";
import { TaskContent } from "./TaskContent";
import { TaskHead } from "./TaskHead";

/**
 * 보드에서 연 작업의 스레드 패널(2026-11-23, 보드 4단계). 맨 위에 작업 머리(상태 · 담당자 · 손잡이)가 서고, 그 아래는 에이전트가 담당한 작업 스레드면
 * 그 작업에서 일하는 세션의 대화(「세션」 탭이 여는 것과 같은 `ProjectSessionView`), 사람이 담당했거나 그 작업의 세션이 없으면 작업의 내용이다(`taskPanel`).
 *
 * ⚠ 작업 스레드의 머리에는 스레드의 「완료하기」를 세우지 않는다. 작업 머리의 「완료하기」가 결과 한 줄과 함께 같은 일(작업과 스레드를 끝낸다)을 한다.
 */
interface Board
{
    readonly tasks: ReadonlyArray<BoardTask>;
    readonly names: Readonly<Record<string, string>>;
    readonly editable: boolean;
}

export function TaskThreadTitle({ title, onBack }: { readonly title: string; readonly onBack: () => void })
{
    return (
        <span className="flex min-w-0 items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="보드로" onClick={onBack}><ArrowLeft aria-hidden /></Button>
            <span className="truncate">{title}</span>
        </span>
    );
}

export function TaskThreadTools({ task, sessions }: { readonly task: BoardTask; readonly sessions: ReadonlyArray<SessionLine> })
{
    const panel = taskPanel(task, sessions);

    return panel.kind === "thread" ? <ProjectSessionOpen sessionId={panel.sessionId} completable={false} /> : null;
}

export function TaskThreadBody({ projectId, task, board, sessions, viewOnly, onOpen }: {
    readonly projectId: string;
    readonly task: BoardTask;
    readonly board: Board;
    readonly sessions: ReadonlyArray<SessionLine>;
    readonly viewOnly: boolean;
    /** 내용의 앞선 작업 · 하위 작업을 누르면 그 작업을 연다 */
    readonly onOpen: (taskId: string) => void;
})
{
    const panel = taskPanel(task, sessions);

    return (
        <div data-slot="task-thread" className="flex h-full min-h-0 flex-col">
            <TaskHead projectId={projectId} task={task} tasks={board.tasks} names={board.names} editable={board.editable} />
            {panel.kind === "thread"
                ? <div className="min-h-0 flex-1"><ProjectSessionView key={panel.sessionId} sessionId={panel.sessionId} threadId={panel.threadId} agent={panel.agent} viewOnly={viewOnly} /></div>
                : <TaskContent task={task} tasks={board.tasks} names={board.names} onOpen={onOpen} />}
        </div>
    );
}

/** 「세션」 탭에서 연 세션이 작업 스레드일 때. 같은 작업 머리를 대화 위에 세운다 */
export function TaskSessionBody({ projectId, task, board, children }: { readonly projectId: string; readonly task: BoardTask; readonly board: Board; readonly children: ReactNode })
{
    return (
        <div data-slot="task-thread" className="flex h-full min-h-0 flex-col">
            <TaskHead projectId={projectId} task={task} tasks={board.tasks} names={board.names} editable={board.editable} />
            <div className="min-h-0 flex-1">{children}</div>
        </div>
    );
}
