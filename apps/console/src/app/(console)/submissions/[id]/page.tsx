import { Suspense } from "react";
import type { Metadata } from "next";

import { ScreenPending } from "@/components/screen/ScreenPending";

import { SubmissionScreen } from "../../_screens/SubmissionScreen";

export const metadata: Metadata = { title: "제출" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <Suspense fallback={<ScreenPending />}><SubmissionScreen params={params} /></Suspense>;
}
