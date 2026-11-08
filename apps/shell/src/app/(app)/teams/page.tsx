import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { TeamsList } from "./_components/TeamsList";

export const metadata: Metadata = { title: "팀" };

export default function TeamsPage()
{
    return <PageTransition><TeamsList /></PageTransition>;
}
