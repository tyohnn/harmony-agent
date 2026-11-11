import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { AgentExplore } from "./_components/AgentExplore";

export const metadata: Metadata = { title: "에이전트" };

export default function Page()
{
    return <PageTransition><AgentExplore /></PageTransition>;
}
