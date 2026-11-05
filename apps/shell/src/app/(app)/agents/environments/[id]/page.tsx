import { Suspense } from "react";
import type { Metadata } from "next";

import { EnvironmentDetail } from "../_components/EnvironmentDetail";

export const metadata: Metadata = { title: "환경" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <Suspense fallback={null}><EnvironmentDetail params={params} /></Suspense>;
}
