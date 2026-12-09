"use client";

import { useEffect, useState } from "react";

import { cn } from "@os-playground/ui/lib/utils";

import type { TocEntry } from "../_lib/headings";

/** 본문을 기다리는 표시. 빈 목차와 가르려고 참조로 견준다(`entries === PENDING`) */
const PENDING: ReadonlyArray<TocEntry> = [];

/**
 * 오른쪽 칸의 「이 페이지에서」. 화면 위쪽에 걸린 제목을 따라 강조가 옮겨 간다.
 * 처음 그릴 때는 첫 제목이 강조되고, 굴리기 시작하면 화면이 지나간 마지막 제목이 강조된다.
 * 본문을 기다리는 동안(`entries` 가 없다)에는 같은 머리 아래 막대가 선다.
 */
export function DocsToc({ entries = PENDING }: { readonly entries?: ReadonlyArray<TocEntry> })
{
    const [active, setActive] = useState<string | undefined>(entries[0]?.id);

    useEffect(() =>
    {
        const headings = entries
            .map((entry) => document.getElementById(entry.id))
            .filter((element): element is HTMLElement => element !== null);

        if (headings.length === 0)
        {
            return;
        }

        const observer = new IntersectionObserver((records) =>
        {
            const visible = records.filter((record) => record.isIntersecting).map((record) => record.target.id);

            if (visible.length > 0)
            {
                setActive(entries.find((entry) => visible.includes(entry.id))?.id);
            }
        }, { rootMargin: "0px 0px -70% 0px" });

        for (const heading of headings)
        {
            observer.observe(heading);
        }

        return () => observer.disconnect();
    }, [entries]);

    if (entries === PENDING)
    {
        return (
            <div className="flex flex-col gap-3 text-sm">
                <p className="text-xs font-semibold text-foreground">이 페이지에서</p>
                <span className="h-4 w-32 rounded bg-muted" />
                <span className="h-4 w-40 rounded bg-muted" />
            </div>
        );
    }

    if (entries.length === 0)
    {
        return null;
    }

    return (
        <nav aria-label="이 페이지에서" className="flex flex-col gap-3 text-sm">
            <p className="text-xs font-semibold text-foreground">이 페이지에서</p>
            <ul className="flex flex-col gap-1">
                {entries.map((entry) => (
                    <li key={entry.id}>
                        <a
                            href={`#${entry.id}`}
                            onClick={() => setActive(entry.id)}
                            className={cn(
                                "block py-1 leading-snug transition-colors",
                                entry.depth === 3 && "pl-3",
                                active === entry.id ? "font-medium text-primary" : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {entry.text}
                        </a>
                    </li>
                ))}
            </ul>
        </nav>
    );
}
