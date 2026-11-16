"use client";

import { SkillAddMenu } from "@/app/(app)/skills/_components/SkillAddMenu";
import { SkillFilterMenu } from "@/app/(app)/skills/_components/SkillFilterMenu";
import { SkillSortMenu } from "@/app/(app)/skills/_components/SkillSortMenu";

import type { ViewParams } from "./view";

/** 스킬 위 줄 오른쪽 끝의 단추들. 탐색이면 카테고리 필터와 정렬이 앞에 선다. 탭 줄(`CustomizeFrame`)과 「모두 보기」 화면이 함께 쓴다 */
export function SkillTools({ params }: { readonly params: ViewParams })
{
    const store = params.view === "store";

    return (
        <>
            {store ? <div className="flex items-center"><SkillFilterMenu params={params} /><SkillSortMenu params={params} /></div> : null}
            <SkillAddMenu />
        </>
    );
}
