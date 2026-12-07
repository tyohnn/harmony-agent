"use client";

import type { RootTaskCard } from "@os-playground/agents";
import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Kanban } from "@os-playground/ui/icons";

import { actorName, taskBadge } from "@/lib/board";

/**
 * 채널 본문(가운데 코디네이터의 대화)에 서는 뿌리 작업의 한 줄 카드(2026-11-23, 보드 4단계). 뿌리 작업마다 하나이고 마지막으로 바뀐 때의 자리에 선다
 * (`lib/taskCards.ts`). 누르면 오른쪽 칸에 그 작업의 스레드 패널이 열린다(`onOpen`). 작은 작업은 보드 탭에서만 본다.
 *
 * ⚠ 카드에는 기다림을 싣지 않는다(뿌리의 카드는 상태만 싣는다). 기다리는 뿌리도 「할 일」로 선다.
 */
export function TaskCardLines({ cards, names, onOpen }: {
    readonly cards: ReadonlyArray<RootTaskCard>;
    readonly names: Readonly<Record<string, string>>;
    readonly onOpen: (taskId: string) => void;
})
{
    return (
        <ul aria-label="작업 카드" className="flex flex-col gap-1.5">
            {cards.map((card) =>
            {
                const badge = taskBadge(card);
                const assignee = actorName(card.assignee, names);

                return (
                    <li key={card.taskId}>
                        <button
                            type="button"
                            data-slot="task-card"
                            onClick={() => onOpen(card.taskId)}
                            aria-label={`작업 ${card.title}, ${badge.label}`}
                            className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-[length:var(--ui-text-sm)] outline-offset-2 transition-colors hover:bg-muted/40"
                        >
                            <Kanban aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate font-medium text-card-foreground">{card.title}</span>
                            {assignee === undefined ? null : <span className="shrink-0 truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{assignee}</span>}
                            <StatusBadge tone={badge.tone} label={badge.label} />
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}
