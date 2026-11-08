import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { VaultsList } from "./_components/VaultsList";

export const metadata: Metadata = { title: "자격 증명 금고" };

export default function Page()
{
    return <PageTransition><VaultsList /></PageTransition>;
}
