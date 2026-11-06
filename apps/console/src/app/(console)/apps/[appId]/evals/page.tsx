import { Suspense } from "react";
import type { Metadata } from "next";

import { Evals } from "../../_components/Evals";

export const metadata: Metadata = { title: "평가" };

export default function Page({ params }: { readonly params: Promise<{ appId: string }> })
{
    return <Suspense fallback={null}><Evals params={params} /></Suspense>;
}
