import type { Metadata } from "next";

import { TeamsList } from "./_components/TeamsList";

export const metadata: Metadata = { title: "팀" };

export default function TeamsPage()
{
    return <TeamsList />;
}
