"use client";

import type { ReactNode } from "react";

import { StatusBadge } from "@os-playground/blocks/status-badge";

import { Markdown } from "@/components/Markdown";
import { actorName, taskBadge, type BoardTask } from "@/lib/board";
import { monthDay } from "@/lib/format";

/**
 * 스레드 대신 서는 작업의 내용(2026-11-23, 보드 4단계). 사람이 담당했거나 아직 스레드가 없는 작업을 누르면 오른쪽 스레드 패널에 브리프 · 결과 ·
 * 앞선 작업 · 하위 작업 · 담당 후보 · 기한이 선다(사람의 결정). 상태와 손잡이는 위의 작업 머리(`TaskHead`)가 갖는다.
 *
 * ⚠ 앞선 작업 · 하위 작업의 줄을 누르면 그 작업을 같은 패널에 연다(`onOpen`).
 */
function Section({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <section aria-label={label} className="flex flex-col gap-1.5">
            <h3 className="text-[length:var(--ui-text-xs)] font-medium text-muted-foreground">{label}</h3>
            {children}
        </section>
    );
}

function TaskLinks({ label, tasks, onOpen }: { readonly label: string; readonly tasks: ReadonlyArray<BoardTask>; readonly onOpen: (taskId: string) => void })
{
    if (tasks.length === 0)
    {
        return null;
    }

    return (
        <Section label={label}>
            <ul className="flex flex-col gap-0.5">
                {tasks.map((each) =>
                {
                    const badge = taskBadge(each);

                    return (
                        <li key={each.id}>
                            <button type="button" onClick={() => onOpen(each.id)} className="flex w-full min-w-0 items-center gap-2 rounded-[var(--surface-radius)] px-1.5 py-1 text-left text-[length:var(--ui-text-sm)] outline-offset-2 hover:bg-muted/40">
                                <StatusBadge tone={badge.tone} label={badge.label} />
                                <span className="truncate">{each.title}</span>
                            </button>
                        </li>
                    );
                })}
            </ul>
        </Section>
    );
}

export function TaskContent({ task, tasks, names, onOpen }: {
    readonly task: BoardTask;
    readonly tasks: ReadonlyArray<BoardTask>;
    readonly names: Readonly<Record<string, string>>;
    readonly onOpen: (taskId: string) => void;
})
{
    const needs = task.needs.flatMap((id) => tasks.filter((each) => each.id === id));
    const children = tasks.filter((each) => each.parentId === task.id).sort((left, right) => left.ordinal - right.ordinal);
    const candidate = task.candidateId === undefined ? undefined : actorName({ type: "instance", instanceId: task.candidateId }, names);
    const facts = [
        ...(candidate === undefined ? [] : [`담당 후보 · ${candidate}`]),
        ...(task.dueAt === undefined ? [] : [`${monthDay(task.dueAt)}까지`]),
        `만든 이 · ${actorName(task.createdBy, names) ?? "사람"}`,
    ];

    return (
        <div data-slot="task-content" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
            <p className="text-[length:var(--ui-text-xs)] text-muted-foreground">{facts.join(" · ")}</p>
            {task.result === undefined ? null : <Section label="결과"><p className="text-[length:var(--ui-text-sm)]">{task.result}</p></Section>}
            <Section label="브리프">
                {task.brief.trim() === ""
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">브리프가 없어요.</p>
                    : <div className="text-[length:var(--ui-text-sm)]"><Markdown text={task.brief} /></div>}
            </Section>
            <TaskLinks label="앞선 작업" tasks={needs} onOpen={onOpen} />
            <TaskLinks label="하위 작업" tasks={children} onOpen={onOpen} />
        </div>
    );
}
