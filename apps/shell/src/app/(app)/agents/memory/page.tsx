import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { MemoryStoreList } from "./_components/MemoryStoreList";

export const metadata: Metadata = { title: "메모리 저장소" };

export default function Page()
{
    return <PageTransition><MemoryStoreList /></PageTransition>;
}
