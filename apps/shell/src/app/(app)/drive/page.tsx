import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { DriveScreen, DriveScreenPending } from "./_components/DriveScreen";

export const metadata: Metadata = { title: "드라이브" };

export default function Page()
{
    return <PageTransition><Suspense fallback={<DriveScreenPending />}><DriveScreen kind="org" /></Suspense></PageTransition>;
}
