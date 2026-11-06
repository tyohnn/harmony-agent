import { Suspense } from "react";
import type { Metadata } from "next";

import { ScreenPending } from "@/components/screen/ScreenPending";

import { SubmitScreen } from "../../../_screens/SubmitScreen";

export const metadata: Metadata = { title: "앱 내기" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <Suspense fallback={<ScreenPending />}><SubmitScreen params={params} /></Suspense>;
}
