import { Suspense } from "react";
import type { Metadata } from "next";

import { SubmitScreen } from "../../../_components/SubmitScreen";

export const metadata: Metadata = { title: "앱 내기" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <Suspense fallback={null}><SubmitScreen params={params} /></Suspense>;
}
