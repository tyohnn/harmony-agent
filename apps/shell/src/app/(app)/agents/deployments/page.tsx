import type { Metadata } from "next";

import { AllDeployments } from "../_components/AllDeployments";

export const metadata: Metadata = { title: "배포" };

export default function Page()
{
    return <AllDeployments />;
}
