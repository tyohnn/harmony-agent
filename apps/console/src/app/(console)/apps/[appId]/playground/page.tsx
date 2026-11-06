import { Suspense } from "react";
import type { Metadata } from "next";

import { Playground } from "../../_components/Playground";

export const metadata: Metadata = { title: "플레이그라운드" };

export default function Page({ params }: { readonly params: Promise<{ appId: string }> })
{
    return <Suspense fallback={null}><Playground params={params} /></Suspense>;
}
