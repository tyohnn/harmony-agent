import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { DeployForm, DeployFormPending } from "../../_components/DeployForm";

export const metadata: Metadata = { title: "배포 만들기" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<DeployFormPending />}><DeployForm params={params} /></Suspense></PageTransition>;
}
