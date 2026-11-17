"use client";

import { PendingText } from "@os-playground/blocks/pending";
import { Card } from "@os-playground/ui/components/card";

import { LogoTilePending } from "@/components/apps/LogoTile";
import { PendingLines, PendingSection } from "@/components/screen/Pending";
import { DetailFrame } from "@/components/screen/DetailFrame";
import { ScreenPending } from "@/components/screen/ScreenFrame";

import { ConnectorTopBar } from "./ConnectorTopBar";

/**
 * 스토어의 카드가 오기 전의 칸. 실제 카드(`StoreCard`)와 같은 프레임(2열 · 가로 배치)에 로고 · 이름 · 설명 두 줄 · 만든 곳 · 오른쪽 버튼 영역만 막대로 선다. 커넥터 탭과 앱 탭이 함께 쓴다.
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
 * 스토어 상세(앱)가 오기 전. 같은 헤더에 이름 영역이 막대로, 로고 · 한 줄 정보 · 설명과 본문 칸 영역이 막대로 선다.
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

const FIELD_LENGTHS = [8, 12, 6, 7, 20, 9] as const;

/**
 * 커넥터 상세가 오기 전. `ConnectorDetail` 과 같은 프레임(위 줄 · 헤더 · 구분선 · 본문과 옆 정보 두 칸)에 값 영역만 막대로 선다. 위 줄의 「← 커넥터」 · 「링크 복사」는
 * 값이 필요 없어 그대로 서고, 헤더의 이름은 `h1` 의 글꼴 그대로 막대가 된다. 본문의 도구 칩도 같은 3열이라 값이 와도 밀리지 않는다.
 */
export function ConnectorDetailPending()
{
    return (
        <DetailFrame busy>
            <ConnectorTopBar />
            <header aria-hidden className="flex flex-wrap items-center gap-x-6 gap-y-4">
                <LogoTilePending size="xl" />
                <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2">
                    <h1 className="font-[family-name:var(--font-heading)] text-[length:var(--heading-font-size-xl)] leading-[var(--heading-line-height-xl)]"><PendingText length={8} /></h1>
                    <p className="line-clamp-2 text-[length:var(--ui-text-md)]"><PendingText length={36} /></p>
                </div>
                <span data-slot="skeleton" className="cn-skeleton h-(--control-height-lg) w-28 shrink-0 animate-pulse rounded-lg" />
            </header>
            <hr className="border-border" />
            <div aria-hidden className="grid gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-10">
                    <div className="flex flex-col gap-4">
                        <PendingLines lines={3} />
                        <span className="font-semibold"><PendingText length={6} /></span>
                        <PendingLines lines={4} />
                    </div>
                    <div className="flex flex-col gap-4">
                        <h2 className="font-[family-name:var(--font-heading)] text-[length:var(--heading-font-size-md)]"><PendingText length={3} /></h2>
                        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {FIELD_LENGTHS.map((length, index) => <li key={index} className="rounded-full bg-muted px-4 py-2 text-[length:var(--ui-text-sm)]"><PendingText length={length} /></li>)}
                        </ul>
                    </div>
                </div>
                <div className="flex min-w-0 flex-col gap-5 text-[length:var(--ui-text-sm)]">
                    {FIELD_LENGTHS.map((length, index) => (
                        <div key={index} className="flex flex-col gap-1.5">
                            <span className="text-[length:var(--ui-text-xs)]"><PendingText length={4} /></span>
                            <span><PendingText length={length} /></span>
                        </div>
                    ))}
                </div>
            </div>
        </DetailFrame>
    );
}
