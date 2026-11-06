import { Suspense } from "react";
import type { Metadata } from "next";

import { ScreenPending } from "@/components/screen/ScreenPending";

import { StoreAppDetail } from "../_components/StoreAppDetail";

export const metadata: Metadata = { title: "앱" };

export default function Page({ params }: { readonly params: Promise<{ slug: string }> })
{
    return <Suspense fallback={<ScreenPending />}><StoreAppDetail params={params} /></Suspense>;
}
