import type { Metadata } from "next";

import { AppsScreen } from "./_components/AppsScreen";

export const metadata: Metadata = { title: "설치한 앱" };

export default function Page()
{
    return <AppsScreen />;
}
