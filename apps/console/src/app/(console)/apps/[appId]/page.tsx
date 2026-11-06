import { Suspense } from "react";
import type { Metadata } from "next";

import { Dashboard } from "../_components/Dashboard";

export const metadata: Metadata = { title: "대시보드" };

export default function Page({ params }: { readonly params: Promise<{ appId: string }> })
{
    return <Suspense fallback={null}><Dashboard params={params} /></Suspense>;
}
