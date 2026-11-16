import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { SkillScreen, SkillScreenPending } from "../../../skills/_components/SkillScreen";
import { loadSkill } from "../../../skills/_lib/loadSkills";

export const metadata: Metadata = { title: "스킬" };

/** 스킬 하나. ⚠ `params` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 스킬과 스토어의 게시 상태를 함께 읽는다(`.claude/rules/data-fetching.md`) */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<SkillScreenPending />}><Skill params={params} /></Suspense></PageTransition>;
}

async function Skill({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    return <SkillScreen page={await loadSkill(id)} />;
}
