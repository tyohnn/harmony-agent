"use client";

import type { ReactNode } from "react";

/**
 * Console 의 구성 단락. 왼쪽에 제목과 흐린 설명이, 오른쪽에 라벨 붙은 칸이 선다(에이전트 상세 · 템플릿 상세의 구성).
 *
 * ⚠ 단락은 `aria-label` 로 제목을 이름 삼는다. e2e 가 단락을 이름으로 찾는다.
 */
export function ConfigSection({ title, optional, description, children }: { readonly title: string; readonly optional?: boolean; readonly description?: string; readonly children: ReactNode })
{
    return (
        <section aria-label={title} className="grid gap-6 border-b border-border py-8 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="flex flex-col gap-1">
                <h2 className="font-medium">{title}{optional === true ? <span className="ml-1 font-normal text-muted-foreground">(선택 사항)</span> : null}</h2>
                {description === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{description}</p>}
            </div>
            <div className="flex min-w-0 flex-col gap-4">{children}</div>
        </section>
    );
}

/** 라벨 붙은 칸 하나. 라벨이 칸을 감싸 칸의 이름이 된다 */
export function ConfigField({ label, optional, children }: { readonly label: string; readonly optional?: boolean; readonly children: ReactNode })
{
    return (
        <label className="flex flex-col gap-1.5">
            <span className="font-medium">{label}{optional === true ? <span className="ml-1 font-normal text-muted-foreground">(선택 사항)</span> : null}</span>
            {children}
        </label>
    );
}
