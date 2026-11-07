import type { Metadata } from "next";

import { MembersScreen } from "@/components/org/MembersScreen";

export const metadata: Metadata = { title: "멤버" };

export default function Page()
{
    return <MembersScreen />;
}
