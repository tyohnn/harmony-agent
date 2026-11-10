import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { NewSession } from "./_components/NewSession";

export const metadata: Metadata = { title: "다이렉트 메시지" };

export default function SessionsPage()
{
    return <PageTransition><NewSession /></PageTransition>;
}
