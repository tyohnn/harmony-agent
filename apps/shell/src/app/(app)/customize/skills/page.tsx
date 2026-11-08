import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { SkillsScreen } from "../../skills/_components/SkillsScreen";

export const metadata: Metadata = { title: "스킬" };

/** 스킬에는 스토어가 없다. 내 항목 목록만 선다 */
export default function SkillsPage()
{
    return <PageTransition><SkillsScreen /></PageTransition>;
}
