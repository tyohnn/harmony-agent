"use client";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Sparkles } from "@os-playground/ui/icons";

import { SkillReviewQueue } from "@/app/(app)/skills/_components/SkillReviewQueue";
import type { ReviewQueue } from "@/lib/skillsApi";

/** 심사 대기 목록. 기다리는 것이 없거나 심사자가 아니면(읽지 못함) 빈 화면이다 */
export function SkillReviewList({ rows }: { readonly rows: ReviewQueue | undefined })
{
    return rows === undefined || rows.length === 0
        ? <EmptyState media={<Sparkles className="size-6" aria-hidden />} title="심사를 기다리는 스킬이 없어요" />
        : <SkillReviewQueue rows={rows} />;
}
