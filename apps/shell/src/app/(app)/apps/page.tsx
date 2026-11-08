import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { AppsScreen } from "./_components/AppsScreen";

export const metadata: Metadata = { title: "설치한 앱" };

export default function Page()
{
    return <PageTransition><AppsScreen /></PageTransition>;
}
