import { Suspense } from "react";
import type { Metadata } from "next";

import { StandaloneSkillDetail } from "@/components/apps/StandaloneSkillDetail";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenPending } from "@/components/screen/ScreenFrame";
import { loadStandalone } from "@/app/(app)/skills/_lib/loadSkills";

export const metadata: Metadata = { title: "스킬" };

async function Body({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    return <StandaloneSkillDetail page={await loadStandalone(id)} />;
}

/**
 * 스토어에 게시된 독립 스킬 하나(`/customize/skills/store/<게시 줄 번호>`). 조직의 스킬 상세(`/customize/skills/<번호>`)와 겹치지 않는다.
 * ⚠ `params` 는 `<Suspense>` 안의 서버 컴포넌트가 기다려 스킬 줄과 파일을 함께 읽는다(`.claude/rules/data-fetching.md`)
 */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<ScreenPending title="스킬" />}><Body params={params} /></Suspense></PageTransition>;
}
