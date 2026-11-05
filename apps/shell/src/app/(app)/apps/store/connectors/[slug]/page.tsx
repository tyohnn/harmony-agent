import { Suspense } from "react";
import type { Metadata } from "next";

import { ConnectorDetail } from "../../_components/ConnectorDetail";

export const metadata: Metadata = { title: "커넥터" };

export default function Page({ params }: { readonly params: Promise<{ slug: string }> })
{
    return <Suspense fallback={null}><ConnectorDetail params={params} /></Suspense>;
}
