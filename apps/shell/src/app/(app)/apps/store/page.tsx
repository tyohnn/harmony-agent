import { Suspense } from "react";
import type { Metadata } from "next";

import { ScreenPending } from "@/components/screen/ScreenPending";

import { StoreScreen } from "./_components/StoreScreen";

export const metadata: Metadata = { title: "스토어" };

export default function Page({ searchParams }: { readonly searchParams: Promise<{ tab?: string }> })
{
    return <Suspense fallback={<ScreenPending />}><StoreScreen searchParams={searchParams} /></Suspense>;
}
