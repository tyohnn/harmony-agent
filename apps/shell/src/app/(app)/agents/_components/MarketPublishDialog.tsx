"use client";

import { useState, useTransition } from "react";

import { MARKET_CATEGORIES, type MarketCategory } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { ErrorText } from "@/components/screen/ErrorText";
import { publishToMarketAction } from "@/app/(app)/_lib/agentMarketActions";
import { MARKET_CATEGORY_LABELS, type MarketAction } from "@/lib/agentMarket";

/**
 * 「마켓플레이스에 게시하기」 창(2026-11-23). 분류를 고르고 지금 버전을 올린다. 올린 버전은 심사를 통과해야 모든 조직에 선다.
 * 올리면 창이 닫히고 제목 옆 배지가 「마켓 심사 중」으로 바뀌어 따로 알리지 않는다.
 *
 * ⚠ 올리지 못하면(스토어 앱이 아닌 앱 · 앱 칸이 없는 정의) 창을 닫지 않고 창구가 준 까닭(빼야 할 앱 포함)을 창 안에 보인다.
 */
export function MarketPublishDialog({ agentId, action, initial, open, onOpenChange }: {
    readonly agentId: string;
    readonly action: Exclude<MarketAction, "withdraw">;
    /** 지난번에 고른 분류 */
    readonly initial: ReadonlyArray<MarketCategory>;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
})
{
    const [picked, setPicked] = useState<ReadonlyArray<MarketCategory>>(initial);
    const [error, setError] = useState<string | null>(null);
    const [busy, startPublish] = useTransition();

    const toggle = (category: MarketCategory): void =>
        setPicked((current) => (current.includes(category) ? current.filter((entry) => entry !== category) : [...current, category]));

    const publish = (): void =>
        startPublish(async () =>
        {
            setError(null);

            const sent = await publishToMarketAction(agentId, picked);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onOpenChange(false);
        });

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{action === "publish" ? "마켓플레이스에 게시하기" : "새 버전을 마켓플레이스에 게시하기"}</DialogTitle>
                    <DialogDescription>심사를 통과하면 모든 조직에 보여요.</DialogDescription>
                </DialogHeader>
                <span id="market-categories-label" className="font-medium">분류 (하나 이상)</span>
                <div role="group" aria-labelledby="market-categories-label" className="flex flex-wrap gap-2">
                    {MARKET_CATEGORIES.map((category) => (
                        <Button key={category} type="button" size="sm" className="rounded-full" variant={picked.includes(category) ? "default" : "secondary"} aria-pressed={picked.includes(category)} onClick={() => toggle(category)}>
                            {MARKET_CATEGORY_LABELS[category]}
                        </Button>
                    ))}
                </div>
                {error === null ? null : <ErrorText>{error}</ErrorText>}
                <DialogFooter>
                    <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>닫기</Button>
                    <Button type="button" disabled={busy || picked.length === 0} onClick={publish}>게시하기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
