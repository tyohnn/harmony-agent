"use client";

import { useState } from "react";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Button } from "@os-playground/ui/components/button";
import { ChevronRight, Plus } from "@os-playground/ui/icons";

import { PendingLines } from "@/components/screen/Pending";
import { actorName, boardRows, openAtFirst, taskBadge, type BoardRow, type BoardTask } from "@/lib/board";
import { monthDay } from "@/lib/format";

import { TaskCreateDialog } from "./TaskCreateDialog";

/**
 * 프로젝트 화면 오른쪽 「보드」 탭(2026-11-23, 보드 4단계). 프로젝트의 작업 트리를 한 줄씩 세운다: 접고 펴기 · 상태 · 제목 · 담당자 · 하위 작업 수 · 기한.
 * 줄을 누르면 오른쪽 칸이 그 작업의 스레드 패널이 된다(`onOpen`, 주소의 `?task=`). 접고 편 것은 화면의 상태다.
 *
 * ⚠ 처음에는 하위 작업이 있는 뿌리만 펴고, 주소가 가리키는 작업이 있으면 그 조상도 편다(`openAtFirst`). 깊이는 4까지라 들여쓰기도 넷이다.
 * ⚠ 「작업 만들기」는 보드를 고칠 수 있는 사람(프로젝트를 만든 사람)에게만 선다. 보기만 하는 사람에게는 줄만 선다.
 */
const INDENT = ["pl-1", "pl-5", "pl-9", "pl-13"] as const;

function Row({ row, names, opened, onToggle, onOpen }: {
    readonly row: BoardRow;
    readonly names: Readonly<Record<string, string>>;
    readonly opened: boolean;
    readonly onToggle: () => void;
    readonly onOpen: () => void;
})
{
    const { task } = row;
    const badge = taskBadge(task);
    const assignee = actorName(task.assignee, names);
    const meta = [
        ...(assignee === undefined ? [] : [assignee]),
        ...(row.children.total === 0 ? [] : [`하위 작업 ${row.children.finished}/${row.children.total}`]),
        ...(task.dueAt === undefined ? [] : [`${monthDay(task.dueAt)}까지`]),
    ];

    return (
        <li className={`flex min-w-0 items-start gap-0.5 ${INDENT[Math.min(row.depth, INDENT.length) - 1]}`}>
            {row.children.total === 0
                ? <span aria-hidden className="size-7 shrink-0" />
                : (
                    <Button variant="ghost" size="icon-sm" aria-label={row.open ? `${task.title} 접기` : `${task.title} 펴기`} aria-expanded={row.open} onClick={onToggle}>
                        <ChevronRight aria-hidden className={`transition-transform motion-reduce:transition-none ${row.open ? "rotate-90" : ""}`} />
                    </Button>
                )}
            <button
                type="button"
                onClick={onOpen}
                aria-current={opened ? "true" : undefined}
                aria-label={`${task.title}, ${badge.label}`}
                className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-[var(--surface-radius)] px-2 py-1.5 text-left outline-offset-2 transition-colors hover:bg-muted/40 aria-[current]:bg-secondary"
            >
                <span className="flex min-w-0 items-center gap-2">
                    <StatusBadge tone={badge.tone} label={badge.label} />
                    <span className="truncate text-[length:var(--ui-text-sm)] font-medium text-card-foreground">{task.title}</span>
                </span>
                {meta.length === 0 ? null : <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{meta.join(" · ")}</span>}
            </button>
        </li>
    );
}

export function BoardPanel({ projectId, tasks, names, editable, agents, opened, onOpen }: {
    readonly projectId: string;
    readonly tasks: ReadonlyArray<BoardTask>;
    readonly names: Readonly<Record<string, string>>;
    readonly editable: boolean;
    /** 담당 후보로 고를 수 있는 이 프로젝트의 에이전트 */
    readonly agents: ReadonlyArray<{ readonly instanceId: string; readonly name: string }>;
    /** 주소가 가리키는 연 작업 */
    readonly opened: string | undefined;
    readonly onOpen: (taskId: string) => void;
})
{
    const [open, setOpen] = useState<ReadonlySet<string>>(() => openAtFirst(tasks, opened));
    const [creating, setCreating] = useState(false);
    const rows = boardRows(tasks, open);
    const toggle = (taskId: string): void =>
        setOpen((current) => (current.has(taskId) ? new Set([...current].filter((id) => id !== taskId)) : new Set([...current, taskId])));

    return (
        <div data-slot="board" className="flex flex-col gap-2 px-3 py-3">
            {editable
                ? (
                    <div className="flex justify-end">
                        <Button variant="outline" size="sm" onClick={() => setCreating(true)}><Plus aria-hidden />작업 만들기</Button>
                        <TaskCreateDialog projectId={projectId} tasks={tasks} agents={agents} parent={undefined} open={creating} onOpenChange={setCreating} />
                    </div>
                )
                : null}
            {rows.length === 0
                ? <p className="px-1 py-2 text-[length:var(--ui-text-sm)] text-muted-foreground">아직 작업이 없어요. 하모니에게 목표를 말하면 작업으로 나눠요.</p>
                : (
                    <ul aria-label="작업 트리" className="flex flex-col gap-0.5">
                        {rows.map((row) => <Row key={row.task.id} row={row} names={names} opened={row.task.id === opened} onToggle={() => toggle(row.task.id)} onOpen={() => onOpen(row.task.id)} />)}
                    </ul>
                )}
        </div>
    );
}

/** 프로젝트를 기다리는 동안의 보드. 같은 자리에 줄 막대만 선다 */
export function BoardPanelPending()
{
    return <div data-slot="board" className="px-4 py-3"><PendingLines lines={4} /></div>;
}
