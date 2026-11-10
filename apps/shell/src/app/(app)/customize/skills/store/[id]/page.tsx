import { Suspense, use } from "react";
import type { Metadata } from "next";

import { StandaloneSkillDetail } from "@/components/apps/StandaloneSkillDetail";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenPending } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "스킬" };

function Body({ params }: { readonly params: Promise<{ id: string }> })
{
    return <StandaloneSkillDetail id={use(params).id} />;
}

/** 스토어에 게시된 독립 스킬 하나(`/customize/skills/store/<게시 줄 번호>`). 조직의 스킬 상세(`/customize/skills/<번호>`)와 겹치지 않는다 */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<ScreenPending title="스킬" />}><Body params={params} /></Suspense></PageTransition>;
}
