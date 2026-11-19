import type { ReactNode } from "react";

import { Sparkles } from "@os-playground/ui/icons";

/**
 * 스킬의 줄 하나와 스킬의 타일. 심사 대기 · 탐색 · 조직 앱의 스킬 목록 · 스토어의 독립 스킬 상세가 함께 쓴다.
 * 스킬 목록 화면은 「앱」 한 곳으로 옮겨(2026-11-16) 조직 앱의 페이지가 스킬을 보인다.
 */
export function Row({ icon, title, tags, caption, detail, trailing }: { readonly icon: ReactNode; readonly title: ReactNode; readonly tags?: ReactNode; readonly caption?: string | undefined; readonly detail?: string; readonly trailing?: ReactNode })
{
    return (
        <div className="flex items-center gap-3 border-b border-border px-1 py-3">
            {icon}
            <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex flex-wrap items-center gap-2">{title}{tags}</span>
                {caption === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{caption}</span>}
                {detail === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{detail}</span>}
            </div>
            {trailing}
        </div>
    );
}

export function SkillTile()
{
    return <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Sparkles className="size-4" /></span>;
}
