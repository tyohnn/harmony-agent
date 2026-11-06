import { Suspense } from "react";
import type { Metadata } from "next";

import { Messages } from "../../_components/Messages";

export const metadata: Metadata = { title: "메시지" };

export default function Page({ params }: { readonly params: Promise<{ appId: string }> })
{
    return <Suspense fallback={null}><Messages params={params} /></Suspense>;
}
