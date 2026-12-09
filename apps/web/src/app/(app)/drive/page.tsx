import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { DriveScreen, DriveScreenPending } from "./_components/DriveScreen";

export const metadata: Metadata = { title: "드라이브" };

export default function Page({ searchParams }: { readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    return <PageTransition><Suspense fallback={<DriveScreenPending />}><DriveScreen searchParams={searchParams} kind="org" /></Suspense></PageTransition>;
}
