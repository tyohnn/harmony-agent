import type { Metadata } from "next";

import { DeploymentSessions } from "../_components/DeploymentSessions";

export const metadata: Metadata = { title: "세션" };

export default function Page()
{
    return <DeploymentSessions />;
}
