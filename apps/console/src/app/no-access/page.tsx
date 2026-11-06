import type { Metadata } from "next";

import { NoAccess } from "./NoAccess";

export const metadata: Metadata = { title: "속한 조직이 없어요" };

export default function NoAccessPage()
{
    return <NoAccess />;
}
