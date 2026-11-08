import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { VaultDetail, VaultDetailPending } from "../_components/VaultDetail";

export const metadata: Metadata = { title: "자격 증명 금고" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<VaultDetailPending />}><VaultDetail params={params} /></Suspense></PageTransition>;
}
