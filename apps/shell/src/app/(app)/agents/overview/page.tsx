import type { Metadata } from "next";

import { AgentsOverview } from "../_components/AgentsOverview";

export const metadata: Metadata = { title: "개요" };

export default function Page()
{
    return <AgentsOverview />;
}
