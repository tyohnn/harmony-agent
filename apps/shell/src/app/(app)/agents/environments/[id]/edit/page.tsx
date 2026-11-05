import { Suspense } from "react";
import type { Metadata } from "next";

import { EnvironmentEditor } from "../../_components/EnvironmentEditor";

export const metadata: Metadata = { title: "환경 고치기" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <Suspense fallback={null}><EnvironmentEditor params={params} /></Suspense>;
}
