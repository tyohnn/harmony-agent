import { Suspense } from "react";
import type { Metadata } from "next";

import { SubmitPending, SubmitScreen } from "../../../_screens/SubmitScreen";

export const metadata: Metadata = { title: "앱 제출" };

export default function Page({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<{ tab?: string | ReadonlyArray<string> }> })
{
    return <Suspense fallback={<SubmitPending />}><SubmitScreen params={params} searchParams={searchParams} /></Suspense>;
}
