import type { Metadata } from "next";

import { AgentsList } from "./_components/AgentsList";

export const metadata: Metadata = { title: "에이전트" };

export default function Page()
{
    return <AgentsList />;
}
