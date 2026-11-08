import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { DeploymentSessions } from "../_components/DeploymentSessions";

export const metadata: Metadata = { title: "세션" };

export default function Page()
{
    return <PageTransition><DeploymentSessions /></PageTransition>;
}
