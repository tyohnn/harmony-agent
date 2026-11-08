import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { NewSession } from "./_components/NewSession";

export const metadata: Metadata = { title: "새 세션" };

export default function SessionsPage()
{
    return <PageTransition><NewSession /></PageTransition>;
}
