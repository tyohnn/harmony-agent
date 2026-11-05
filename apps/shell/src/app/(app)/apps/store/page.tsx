import { Suspense } from "react";
import type { Metadata } from "next";

import { StoreScreen } from "./_components/StoreScreen";

export const metadata: Metadata = { title: "스토어" };

export default function Page({ searchParams }: { readonly searchParams: Promise<{ tab?: string }> })
{
    return <Suspense fallback={null}><StoreScreen searchParams={searchParams} /></Suspense>;
}
