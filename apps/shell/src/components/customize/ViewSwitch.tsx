"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { SegmentedControl } from "@os-playground/ui/blocks/segmented-control";
import { TableSearch } from "@os-playground/ui/blocks/table-search";
import { cn } from "@os-playground/ui/lib/utils";

import { viewQuery, type View, type ViewParams } from "./view";

/**
 * 사용자 지정 · 앱 화면의 공통 위 줄: 「내 항목 / 스토어」 세그먼트 · 검색칸 · 오른쪽의 `+ 추가` 자리(`children`).
 * 보기와 검색은 주소의 `?view=` · `?q=` 에 둔다(처음 보기는 적지 않는다). 주소를 바꿀 때 기록을 쌓지 않는다(`replace`).
 */
export function ViewSwitch({ params, label, fallback = "mine", storeLabel = "스토어", inBar = false, hideView = false, children }: {
    readonly params: ViewParams;
    /** 주소에 `?view=` 가 없을 때의 처음 보기. 사용자 지정은 탐색(`store`), 앱은 내 항목(`mine`)이다 */
    readonly fallback?: View;
    /** 검색칸이 찾는 것(「스킬」 · 「커넥터」 · 「앱」) */
    readonly label: string;
    /** 두 번째 보기의 이름. 사용자 지정은 「탐색」이다 */
    readonly storeLabel?: string;
    /** 사용자 지정의 탭 줄 오른쪽 자리(`CustomizeFrame`)에 서는 모양이다. 줄은 만들지 않고 구분선 · 보기 · 오른쪽 끝의 검색과 단추만 낸다 */
    readonly inBar?: boolean;
    /** 보기 세그먼트를 두지 않고 검색과 단추만 오른쪽에 둔다(한 묶음만 펼친 목록) */
    readonly hideView?: boolean;
    readonly children?: ReactNode;
})
{
    const router = useRouter();
    const pathname = usePathname();
    const [text, setText] = useState(params.query);

    // 보기를 바꾸면 펼친 묶음은 접는다. 정렬은 남긴다
    const go = (next: ViewParams): void => router.replace(`${pathname}${viewQuery(next, fallback)}`, { scroll: false });
    const bar = hideView;

    const segmented = (
        <SegmentedControl
            label="보기"
            options={[{ value: "mine", label: "내 항목" }, { value: "store", label: storeLabel }]}
            value={params.view}
            onValueChange={(view) => go({ ...params, view, query: text, ...(view === "mine" ? { section: undefined } : {}) })}
        />
    );
    const search = (
        <TableSearch
            label={`${label} 찾기`}
            placeholder={bar ? "검색" : `${label} 찾기`}
            value={text}
            onValueChange={(next) =>
            {
                setText(next);
                go({ ...params, query: next });
            }}
            className={cn("h-[var(--control-height-sm)]", bar ? "w-72" : "w-64")}
        />
    );

    if (inBar)
    {
        return (
            <>
                <span aria-hidden className="mx-1 h-5 w-px bg-border" />
                {segmented}
                <div className="ml-auto flex items-center gap-2">
                    {search}
                    {children}
                </div>
            </>
        );
    }

    return bar
        ? (
            <div data-slot="view-switch" className="flex flex-wrap items-center gap-x-2 gap-y-3">
                <div className="ml-auto flex items-center gap-2">
                    {search}
                    {children}
                </div>
            </div>
        )
        : (
            <div data-slot="view-switch" className="flex flex-wrap items-center gap-2">
                {segmented}
                {search}
                {children === undefined ? null : <div className="ml-auto flex items-center gap-2">{children}</div>}
            </div>
        );
}
