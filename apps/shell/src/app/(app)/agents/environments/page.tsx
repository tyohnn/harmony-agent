import type { Metadata } from "next";

import { EnvironmentsList } from "./_components/EnvironmentsList";

export const metadata: Metadata = { title: "환경" };

export default function Page()
{
    return <EnvironmentsList />;
}
