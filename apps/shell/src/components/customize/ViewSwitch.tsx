"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { SegmentedControl } from "@os-playground/ui/blocks/segmented-control";
import { TableSearch } from "@os-playground/ui/blocks/table-search";

import { viewQuery, type ViewParams } from "./view";

/**
 * 사용자 지정 · 앱 화면의 공통 위 줄: 「내 항목 / 스토어」 세그먼트 · 검색칸 · 오른쪽의 `+ 추가` 자리(`children`).
 * 보기와 검색은 주소의 `?view=store` · `?q=` 에 둔다. 주소를 바꿀 때 기록을 쌓지 않는다(`replace`).
 */
export function ViewSwitch({ params, label, children }: {
    readonly params: ViewParams;
    /** 검색칸이 찾는 것(「스킬」 · 「커넥터」 · 「앱」) */
    readonly label: string;
    readonly children?: ReactNode;
})
{
    const router = useRouter();
    const pathname = usePathname();
    const [text, setText] = useState(params.query);

    const go = (next: ViewParams): void => router.replace(`${pathname}${viewQuery(next)}`, { scroll: false });

    return (
        <div data-slot="view-switch" className="flex flex-wrap items-center gap-2">
            <SegmentedControl
                label="보기"
                options={[{ value: "mine", label: "내 항목" }, { value: "store", label: "스토어" }]}
                value={params.view}
                onValueChange={(view) => go({ view, query: text })}
            />
            <TableSearch
                label={`${label} 찾기`}
                placeholder={`${label} 찾기`}
                value={text}
                onValueChange={(next) =>
                {
                    setText(next);
                    go({ view: params.view, query: next });
                }}
                className="w-64"
            />
            {children === undefined ? null : <div className="ml-auto flex items-center gap-2">{children}</div>}
        </div>
    );
}
