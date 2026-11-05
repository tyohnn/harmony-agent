import type { Metadata } from "next";

import { DevScreen } from "./_components/DevScreen";

export const metadata: Metadata = { title: "개발자" };

export default function Page()
{
    return <DevScreen />;
}
