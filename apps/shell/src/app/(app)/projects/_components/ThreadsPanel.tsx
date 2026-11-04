"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@os-playground/ui/components/collapsible";
import { ChevronDown, Pin } from "@os-playground/ui/icons";

import { ago } from "@/lib/format";
import { paths } from "@/lib/paths";

/**
 * 스레드 칸. 실물 앱의 프로젝트 화면 오른쪽 칸을 따른다(화면 사진): 아티팩트 ▾ · 고정됨 · N ▾ · 내 답변 대기 중 · N ▾.
 *
 * ⚠ 「내 답변 대기 중」은 사람이 할 일이 있는 스레드다. 승인을 기다리거나, 끝나서 다음 말을 기다리거나, 멈춘 스레드다.
 * ⚠ 줄의 둘째 줄은 마지막 답의 첫 줄(멈췄으면 그 까닭)이다. 실물처럼 「— 」로 시작한다.
 */
export interface ThreadRow
{
    readonly id: string;
    readonly title: string;
    readonly status: "starting" | "running" | "waiting" | "finished" | "failed";
    readonly summary: string;
    readonly updatedAt: string;
    readonly pinned: boolean;
}

const STATUS_MARK: Readonly<Record<ThreadRow["status"], { readonly mark: string; readonly label: string; readonly className: string }>> = {
    starting: { mark: "◌", label: "여는 중", className: "text-muted-foreground" },
    running: { mark: "◌", label: "도는 중", className: "text-muted-foreground animate-pulse" },
    waiting: { mark: "◐", label: "승인을 기다려요", className: "text-warning" },
    finished: { mark: "◐", label: "답을 기다려요", className: "text-warning" },
    failed: { mark: "✕", label: "멈췄어요", className: "text-destructive" },
};

function Group({ label, count, children }: { readonly label: string; readonly count?: number; readonly children: ReactNode })
{
    return (
        <Collapsible defaultOpen className="flex flex-col">
            <CollapsibleTrigger className="flex items-center gap-1 py-2 text-left text-muted-foreground">
                {label}{count === undefined ? "" : ` · ${count}`}
                <ChevronDown className="size-3" aria-hidden />
            </CollapsibleTrigger>
            <CollapsibleContent>{children}</CollapsibleContent>
        </Collapsible>
    );
}

function Row({ thread, now, onPin }: { readonly thread: ThreadRow; readonly now: number; readonly onPin: () => void })
{
    const status = STATUS_MARK[thread.status];

    return (
        <li className="group flex items-start gap-2 rounded-md px-2 py-2 hover:bg-muted/50">
            <span role="img" aria-label={status.label} className={`mt-0.5 w-4 shrink-0 text-center ${status.className}`}>{status.mark}</span>
            <Link href={paths.session(thread.id)} className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-baseline gap-2">
                    <span className="truncate">{thread.title}</span>
                    <span className="ml-auto shrink-0 text-[length:var(--ui-text-xs)] text-muted-foreground">{ago(thread.updatedAt, now)}</span>
                </span>
                {thread.summary === "" ? null : <span className="line-clamp-2 text-[length:var(--ui-text-sm)] text-muted-foreground">— {thread.summary}</span>}
            </Link>
            <Button variant="ghost" size="icon-xs" className="opacity-0 group-hover:opacity-100" aria-label={thread.pinned ? "고정 해제" : "고정"} onClick={onPin}>
                <Pin aria-hidden />
            </Button>
        </li>
    );
}

export function ThreadsPanel({ threads, onPin }: { readonly threads: ReadonlyArray<ThreadRow>; readonly onPin: (thread: ThreadRow) => void })
{
    const [now, setNow] = useState(0);

    useEffect(() => setNow(Date.now()), [threads]);

    const pinned = threads.filter((thread) => thread.pinned);
    const waiting = threads.filter((thread) => !thread.pinned && (thread.status === "waiting" || thread.status === "finished" || thread.status === "failed"));
    const running = threads.filter((thread) => !thread.pinned && (thread.status === "running" || thread.status === "starting"));
    const rows = (list: ReadonlyArray<ThreadRow>): ReactNode => (
        <ul className="flex flex-col">{list.map((thread) => <Row key={thread.id} thread={thread} now={now} onPin={() => onPin(thread)} />)}</ul>
    );

    return (
        <div className="flex flex-col gap-2 px-3 pb-4 text-[length:var(--ui-text-sm)]">
            <Group label="아티팩트">
                <p className="pb-2 text-muted-foreground">이 프로젝트에서 게시된 아티팩트가 아직 없어요.</p>
            </Group>
            {pinned.length === 0 ? null : <Group label="고정됨" count={pinned.length}>{rows(pinned)}</Group>}
            <Group label="내 답변 대기 중" count={waiting.length}>{waiting.length === 0 ? <p className="pb-2 text-muted-foreground">기다리는 스레드가 없어요.</p> : rows(waiting)}</Group>
            {running.length === 0 ? null : <Group label="진행 중" count={running.length}>{rows(running)}</Group>}
        </div>
    );
}
