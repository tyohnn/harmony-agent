import { Suspense } from "react";
import type { Metadata } from "next";

import { EnvironmentEditor } from "../_components/EnvironmentEditor";

export const metadata: Metadata = { title: "환경 만들기" };

export default function Page({ searchParams }: { readonly searchParams: Promise<{ preset?: string }> })
{
    return <Suspense fallback={null}><EnvironmentEditor searchParams={searchParams} /></Suspense>;
}
