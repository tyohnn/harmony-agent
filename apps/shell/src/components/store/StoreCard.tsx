"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Check, Plus } from "@os-playground/ui/icons";

/**
 * 탐색의 카드 프레임. 스킬 탐색과 커넥터 탐색이 함께 쓴다(실물 Claude 의 카드와 같은 모양).
 * 왼쪽에 로고 타일, 가운데에 이름 · 설명 두 줄 · 만든 곳, 오른쪽 위에 정사각 버튼 하나가 선다.
 *
 * ⚠ 카드와 줄은 겹쳐 둔 링크 하나가 카드 전체를 누르게 하고(`after:absolute after:inset-0`), 「+」는 그 뒤에 그려 위로 올린다. 링크 안에 링크를 두지 않는다.
 */
export function StoreCardGrid({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return <ul aria-label={label} data-reveal="" className="grid gap-3 sm:grid-cols-2">{children}</ul>;
}

/** 카드를 가리키는 데이터 속성의 이름(e2e 와 화면의 표식). 스킬 카드는 `data-store-skill`, 커넥터 카드는 `data-connector` 다 */
export type StoreCardMark = "data-store-skill" | "data-connector";

export function StoreCard({ mark, markValue, href, tile, name, verified = false, description, byline, action }: {
    readonly mark: StoreCardMark;
    readonly markValue: string;
    readonly href: string;
    readonly tile: ReactNode;
    readonly name: string;
    /** 이름 옆에 작은 검증 표시를 세운다 */
    readonly verified?: boolean;
    readonly description?: string | undefined;
    readonly byline: string;
    readonly action: ReactNode;
})
{
    const title = <Link href={href} className="font-medium after:absolute after:inset-0 focus-visible:outline-none">{name}</Link>;

    return (
        <li {...{ [mark]: markValue }}>
            <Card className="relative h-full flex-row items-start gap-3 px-4 py-4 hover:bg-muted/50 focus-within:outline-2 focus-within:outline-ring">
                {tile}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {verified
                        ? <span className="flex min-w-0 items-center gap-1.5 [&>a]:truncate">{title}<VerifiedMark /></span>
                        : title}
                    {description === undefined ? null : <span className="line-clamp-2 text-[length:var(--ui-text-sm)] text-muted-foreground">{description}</span>}
                    <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{byline}</span>
                </div>
                {action}
            </Card>
        </li>
    );
}

function VerifiedMark()
{
    return <span role="img" aria-label="검증됨" className="flex shrink-0 text-muted-foreground"><Check className="size-3 rounded-full border border-current p-px" aria-hidden /></span>;
}

/** 오른쪽 위의 버튼. 설치한 것은 ✓ 표시(누르는 버튼이 아님), 아니면 「+」 버튼이고 상세로 간다 */
export function StoreAddButton({ name, href, installed, tone = "muted" }: {
    readonly name: string;
    readonly href: string;
    readonly installed: boolean;
    /** 설치됨 표시의 색. 스킬은 흐린 색, 커넥터는 초록이다 */
    readonly tone?: "muted" | "success";
})
{
    return installed
        ? <span role="img" aria-label="설치됨" className={`relative flex size-8 shrink-0 items-center justify-center rounded-lg ${tone === "success" ? "text-success" : "text-muted-foreground"}`}><Check className="size-4" aria-hidden /></span>
        : <Button variant="outline" size="icon" className="relative shrink-0" aria-label={`${name} 추가`} nativeButton={false} render={<Link href={href} />}><Plus aria-hidden /></Button>;
}
