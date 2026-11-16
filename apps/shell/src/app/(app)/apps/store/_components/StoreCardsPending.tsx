"use client";

import { PendingText } from "@os-playground/blocks/pending";
import { Card } from "@os-playground/ui/components/card";

import { LogoTilePending } from "@/components/apps/LogoTile";
import { PendingLines, PendingSection } from "@/components/screen/Pending";
import { ScreenPending } from "@/components/screen/ScreenFrame";

/**
 * 스토어의 카드가 오기 전의 칸. 실제 카드(`StoreCard`)와 같은 틀(2열 · 가로 배치)에 로고 · 이름 · 설명 두 줄 · 만든 곳 · 오른쪽 단추 자리만 막대로 선다. 커넥터 탭과 앱 탭이 함께 쓴다.
 */
export function StoreCardsPending({ label }: { readonly label: string })
{
    return (
        <ul aria-label={label} aria-busy className="grid gap-3 sm:grid-cols-2">
            {[7, 5, 9, 6, 8, 4].map((length) => (
                <li key={length} aria-hidden>
                    <Card className="h-full flex-row items-start gap-3 px-4 py-4">
                        <LogoTilePending />
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="font-medium"><PendingText length={length} /></span>
                            <PendingLines className="text-[length:var(--ui-text-sm)]" />
                            <span className="text-[length:var(--ui-text-sm)]"><PendingText length={10} /></span>
                        </div>
                        <span aria-hidden data-slot="skeleton" className="cn-skeleton size-8 shrink-0 animate-pulse rounded-lg" />
                    </Card>
                </li>
            ))}
        </ul>
    );
}

/**
 * 스토어 상세(앱 · 커넥터)가 오기 전. 같은 머리에 이름 자리가 막대로, 로고 · 한 줄 정보 · 설명과 본문 칸 자리가 막대로 선다.
 */
export function StoreDetailPending()
{
    return (
        <ScreenPending>
            <div aria-hidden className="-mt-3 flex flex-wrap items-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                <LogoTilePending />
                <PendingText length={14} />
            </div>
            <p aria-hidden><PendingText length={30} /></p>
            <PendingSection blocks={2} />
        </ScreenPending>
    );
}
