import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { StoreAppDetail } from "../store/_components/StoreAppDetail";
import { StoreDetailPending } from "../store/_components/StoreCardsPending";

export const metadata: Metadata = { title: "앱" };

export default function Page({ params }: { readonly params: Promise<{ slug: string }> })
{
    return <PageTransition><Suspense fallback={<StoreDetailPending />}><StoreAppDetail params={params} /></Suspense></PageTransition>;
}
