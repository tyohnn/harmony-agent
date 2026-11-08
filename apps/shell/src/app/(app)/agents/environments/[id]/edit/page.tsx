import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { FormScreenPending } from "@/components/screen/ScreenFrame";

import { EnvironmentEditor } from "../../_components/EnvironmentEditor";

export const metadata: Metadata = { title: "환경 고치기" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<FormScreenPending crumbs={["환경"]} title="환경 고치기" />}><EnvironmentEditor params={params} /></Suspense></PageTransition>;
}
