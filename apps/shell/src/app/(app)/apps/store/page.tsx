import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { StoreScreen, StoreScreenPending } from "./_components/StoreScreen";

export const metadata: Metadata = { title: "스토어" };

export default function Page({ searchParams }: { readonly searchParams: Promise<{ tab?: string }> })
{
    return <PageTransition><Suspense fallback={<StoreScreenPending />}><StoreScreen searchParams={searchParams} /></Suspense></PageTransition>;
}
