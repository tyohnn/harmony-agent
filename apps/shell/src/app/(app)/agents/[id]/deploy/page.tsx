import { Suspense } from "react";
import type { Metadata } from "next";

import { ScreenPending } from "@/components/screen/ScreenPending";

import { DeployForm } from "../../_components/DeployForm";

export const metadata: Metadata = { title: "배포 만들기" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <Suspense fallback={<ScreenPending />}><DeployForm params={params} /></Suspense>;
}
