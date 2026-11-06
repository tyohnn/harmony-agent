import { Suspense } from "react";
import type { Metadata } from "next";

import { SubmissionScreen } from "../../_components/SubmissionScreen";

export const metadata: Metadata = { title: "제출" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <Suspense fallback={null}><SubmissionScreen params={params} /></Suspense>;
}
