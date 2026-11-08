import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { ConnectorDetail } from "../../_components/ConnectorDetail";
import { StoreDetailPending } from "../../_components/StoreCardsPending";

export const metadata: Metadata = { title: "커넥터" };

export default function Page({ params }: { readonly params: Promise<{ slug: string }> })
{
    return <PageTransition><Suspense fallback={<StoreDetailPending />}><ConnectorDetail params={params} /></Suspense></PageTransition>;
}
