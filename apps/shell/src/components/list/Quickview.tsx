"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";

import { CodeBlock } from "@os-playground/ui/blocks/code-block";
import { Button } from "@os-playground/ui/components/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@os-playground/ui/components/sheet";
import { ArrowDown, ArrowRight, ArrowUp, X } from "@os-playground/ui/icons";

/**
 * 빠른 보기. 목록을 떠나지 않고 줄 하나를 오른쪽 버전에서 본다(Console 의 Quickview).
 * 헤더에 「종류 번호」 · ↑ ↓(이전 · 다음 줄) · ✕, 아래에 이름과 「열기」, 키-값 요약, 그리고 「렌더링됨 | API」 세그먼트 컨트롤이 선다.
 *
 * ⚠ 내용은 목록마다 꽂는다(`QuickviewSpec`). `summary` 는 키-값 줄, `extra` 는 그 아래에 더 둘 구획이다.
 *    API 쪽은 줄의 원문(`raw`)을 JSON 으로 그대로 보인다.
 */
export interface QuickviewSpec<T>
{
    /** 헤더의 종류 이름. 예: 「에이전트」 */
    readonly kind: string;
    readonly title: (row: T) => string;
    /** 「열기」가 가는 주소 */
    readonly openHref: (row: T) => string;
    readonly summary: (row: T) => ReadonlyArray<{ readonly label: string; readonly value: ReactNode }>;
    /** API 쪽에 보일 원문 */
    readonly raw: (row: T) => unknown;
    /** API 쪽 위에 적을 읽기 주소. 예: `/api/agents/…` */
    readonly apiPath?: (row: T) => string;
    readonly extra?: (row: T) => ReactNode;
}

type View = "rendered" | "api";

export function Quickview<T>({ spec, rows, activeId, getId, displayId, onChange }: {
    readonly spec: QuickviewSpec<T>;
    readonly rows: ReadonlyArray<T>;
    readonly activeId: string | null;
    readonly getId: (row: T) => string;
    readonly displayId: (row: T) => string;
    readonly onChange: (id: string | null) => void;
})
{
    const [view, setView] = useState<View>("rendered");
    const index = activeId === null ? -1 : rows.findIndex((row) => getId(row) === activeId);
    const row = rows[index];
    const move = (step: number): void =>
    {
        const next = rows[index + step];

        if (next !== undefined)
        {
            onChange(getId(next));
        }
    };

    return (
        <Sheet open={row !== undefined} onOpenChange={(open) => { if (!open) { onChange(null); } }}>
            <SheetContent side="right" showCloseButton={false} className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
                {row === undefined
                    ? null
                    : (
                        <>
                            <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{spec.kind}</span>
                                <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--ui-text-sm)]">{displayId(row)}</span>
                                <Button type="button" variant="ghost" size="icon-sm" aria-label="이전 줄" disabled={index <= 0} onClick={() => move(-1)}><ArrowUp aria-hidden /></Button>
                                <Button type="button" variant="ghost" size="icon-sm" aria-label="다음 줄" disabled={index >= rows.length - 1} onClick={() => move(1)}><ArrowDown aria-hidden /></Button>
                                <SheetClose render={<Button type="button" variant="ghost" size="icon-sm" aria-label="닫기" />}><X aria-hidden /></SheetClose>
                            </div>
                            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
                                <div className="flex items-center gap-3">
                                    <SheetTitle className="min-w-0 flex-1 truncate">{spec.title(row)}</SheetTitle>
                                    <Button type="button" variant="outline" size="sm" nativeButton={false} render={<Link href={spec.openHref(row)} />}>열기<ArrowRight data-icon="inline-end" aria-hidden /></Button>
                                </div>
                                {view === "api"
                                    ? <CodeBlock size="sm" title={spec.apiPath === undefined ? "응답" : `GET ${spec.apiPath(row)}`} code={JSON.stringify(spec.raw(row), null, 2)} />
                                    : (
                                        <>
                                            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-[length:var(--ui-text-sm)]">
                                                {spec.summary(row).map((item) => (
                                                    <div key={item.label} className="contents">
                                                        <dt className="text-muted-foreground">{item.label}</dt>
                                                        <dd className="min-w-0 break-words">{item.value}</dd>
                                                    </div>
                                                ))}
                                            </dl>
                                            {spec.extra?.(row)}
                                        </>
                                    )}
                            </div>
                            <div className="flex justify-end border-t border-border px-4 py-3">
                                <div role="radiogroup" aria-label="보기 방식" className="grid grid-cols-2 rounded-md bg-muted p-1">
                                    <Button type="button" size="sm" role="radio" aria-checked={view === "rendered"} variant={view === "rendered" ? "secondary" : "ghost"} onClick={() => setView("rendered")}>렌더링됨</Button>
                                    <Button type="button" size="sm" role="radio" aria-checked={view === "api"} variant={view === "api" ? "secondary" : "ghost"} onClick={() => setView("api")}>API</Button>
                                </div>
                            </div>
                        </>
                    )}
            </SheetContent>
        </Sheet>
    );
}
