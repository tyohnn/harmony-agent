import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { EnvironmentsList } from "./_components/EnvironmentsList";

export const metadata: Metadata = { title: "환경" };

export default function Page()
{
    return <PageTransition><EnvironmentsList /></PageTransition>;
}
