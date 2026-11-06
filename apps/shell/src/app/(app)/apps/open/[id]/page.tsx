import { Suspense } from "react";
import type { Metadata } from "next";

import { OpenScreen } from "../../_components/OpenScreen";

export const metadata: Metadata = { title: "앱 열기" };

export default function Page({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<{ prompt?: string }> })
{
    return <Suspense fallback={null}><OpenScreen params={params} searchParams={searchParams} /></Suspense>;
}
