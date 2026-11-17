"use client";

import { PendingText } from "@os-playground/blocks/pending";
import { Card } from "@os-playground/ui/components/card";

import { LogoTilePending } from "@/components/apps/LogoTile";
import { PendingLines } from "@/components/screen/Pending";
import { paths } from "@/lib/paths";

import { AppDetailPending } from "../../_components/detail/AppDetail";

/**
 * 스토어의 카드가 오기 전의 칸. 같은 카드에 로고 · 이름 · 한 줄 · 설명 두 줄 자리만 막대로 선다. 커넥터 탭과 앱 탭이 함께 쓴다.
 */
export function StoreCardsPending({ label }: { readonly label: string })
{
    return (
        <ul aria-label={label} aria-busy className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[7, 5, 9, 6, 8, 4].map((length) => (
                <li key={length} aria-hidden>
                    <Card className="h-full gap-2 px-4 py-4">
                        <span className="flex items-center gap-3">
                            <LogoTilePending />
                            <span className="flex min-w-0 flex-col">
                                <span className="font-medium"><PendingText length={length} /></span>
                                <span className="text-[length:var(--ui-text-xs)] text-muted-foreground"><PendingText length={10} /></span>
                            </span>
                        </span>
                        <PendingLines className="text-[length:var(--ui-text-sm)]" />
                    </Card>
                </li>
            ))}
        </ul>
    );
}

/** 스토어 상세(앱 · 커넥터)가 오기 전. 앱 상세의 한 모양(`AppDetailPending`)이 「← 앱」과 함께 선다 */
export function StoreDetailPending()
{
    return <AppDetailPending back={{ label: "앱", href: paths.apps() }} />;
}
