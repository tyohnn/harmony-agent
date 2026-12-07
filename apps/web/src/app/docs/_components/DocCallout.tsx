import type { ReactNode } from "react";

import { Info, Megaphone, Sparkles, TriangleAlert } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { CALLOUT_TITLES, type CalloutKind } from "../_lib/blocks";

const LOOK: Readonly<Record<CalloutKind, { readonly icon: ReactNode; readonly tone: string }>> = {
    note: { icon: <Info aria-hidden className="size-4" />, tone: "border-border bg-muted/40 [&>header]:text-foreground" },
    tip: { icon: <Sparkles aria-hidden className="size-4" />, tone: "border-primary/30 bg-primary/5 [&>header]:text-primary" },
    important: { icon: <Megaphone aria-hidden className="size-4" />, tone: "border-primary/40 bg-primary/10 [&>header]:text-primary" },
    warning: { icon: <TriangleAlert aria-hidden className="size-4" />, tone: "border-destructive/40 bg-destructive/5 [&>header]:text-destructive" },
};

const kindOf = (value: string | undefined): CalloutKind =>
    value === "tip" || value === "important" || value === "warning" ? value : "note";

/** 본문의 안내 상자(`> [!NOTE]`). 갈래마다 아이콘 · 이름 · 색이 다르다 */
export function DocCallout({ kind, children }: { readonly kind: string | undefined; readonly children: ReactNode })
{
    const callout = kindOf(kind);
    const look = LOOK[callout];

    return (
        <aside className={cn("my-6 rounded-xl border px-4 py-3 text-sm [&_p]:my-1.5 [&_p]:leading-6 [&_ul]:my-1.5", look.tone)}>
            <header className="flex items-center gap-2 font-semibold">
                {look.icon}
                {CALLOUT_TITLES[callout]}
            </header>
            {children}
        </aside>
    );
}
