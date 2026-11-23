"use client";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Sparkles } from "@os-playground/ui/icons";

import { SkillReviewQueue } from "@/app/(app)/skills/_components/SkillReviewQueue";
import type { MarketReviewRow } from "@/lib/agentsApi";
import type { ReviewQueue } from "@/lib/skillsApi";

import { MarketReviewQueue } from "./MarketReviewQueue";

/**
 * 심사 대기 목록. 스토어에 올린 스킬과 마켓플레이스에 올린 에이전트(2026-11-23)를 같은 심사자가 한 화면에서 본다.
 * 기다리는 것이 없거나 심사자가 아니면(읽지 못함) 빈 화면이다.
 */
export function SkillReviewList({ rows, agents }: { readonly rows: ReviewQueue | undefined; readonly agents: ReadonlyArray<MarketReviewRow> | undefined })
{
    return (rows === undefined || rows.length === 0) && (agents === undefined || agents.length === 0)
        ? <EmptyState media={<Sparkles className="size-6" aria-hidden />} title="심사를 기다리는 스킬과 에이전트가 없어요" />
        : (
            <div className="flex flex-col gap-8">
                <SkillReviewQueue rows={rows} />
                <MarketReviewQueue rows={agents} />
            </div>
        );
}
