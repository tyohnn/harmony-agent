import type { Metadata } from "next";

import { AppsScreen } from "./_components/AppsScreen";

export const metadata: Metadata = { title: "내 앱" };

export default function Page()
{
    return <AppsScreen />;
}
