import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { CreateAgent } from "../_components/CreateAgent";

export const metadata: Metadata = { title: "에이전트 만들기" };

export default function Page()
{
    return <PageTransition><CreateAgent /></PageTransition>;
}
