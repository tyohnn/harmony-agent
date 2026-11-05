import type { Metadata } from "next";

import { MembersScreen } from "@/components/org/MembersScreen";

export const metadata: Metadata = { title: "구성원" };

export default function Page()
{
    return <MembersScreen />;
}
