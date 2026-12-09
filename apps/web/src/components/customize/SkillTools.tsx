"use client";

import { SkillFilterMenu } from "@/app/(app)/skills/_components/SkillFilterMenu";
import { SkillSortMenu } from "@/app/(app)/skills/_components/SkillSortMenu";

import type { ViewParams } from "./view";

/** 스토어의 스킬 갈래 위에 서는 카테고리 필터와 정렬. 스킬을 더하는 일은 조직 앱의 「스킬 추가」가 한다(2026-11-16) */
export function SkillTools({ params }: { readonly params: ViewParams })
{
    return <div className="flex items-center"><SkillFilterMenu params={params} /><SkillSortMenu params={params} /></div>;
}
