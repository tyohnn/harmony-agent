"use client";

import { useState, type ReactNode } from "react";

import { ChevronRight } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

/**
 * 사이드 패널 안의 접히는 줄. 이름 옆에 셰브런을 두고, 오른쪽 끝에 접힌 동안의 요약(「2개 연결됨」)을 둔다.
 *
 * ⚠ `summary` 는 접혔을 때만 보인다. 펴면 그 아래 목록이 같은 말을 하므로 겹쳐 세우지 않는다. 항상 보여야 하는 수는 `count` 로 넘긴다.
 * ⚠ `variant="section"` 은 레일의 칸 이름(커넥터 · 메모리)으로 서는 줄이다. 다른 칸의 이름처럼 작고 흐리게 쓴다.
 */
export function Fold({ title, summary, count, variant = "row", children }: {
    readonly title: string;
    readonly summary?: string;
    readonly count?: number;
    readonly variant?: "row" | "section";
    readonly children: ReactNode;
})
{
    const [open, setOpen] = useState(false);

    return (
        <div className="flex flex-col">
            <button
                type="button"
                aria-expanded={open}
                className={cn("flex w-full items-center gap-1 rounded text-left", variant === "section" ? "text-[length:var(--ui-text-xs)] text-muted-foreground hover:text-foreground" : "py-0.5")}
                onClick={() => setOpen((current) => !current)}
            >
                <span>{title}</span>
                <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open ? "rotate-90" : "")} />
                {count === undefined ? null : <span className="text-muted-foreground tabular-nums">{count}</span>}
                {summary === undefined || open ? null : <span className="ml-auto text-muted-foreground tabular-nums">{summary}</span>}
            </button>
            {open ? <div className="pt-2">{children}</div> : null}
        </div>
    );
}
