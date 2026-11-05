import type { Metadata } from "next";

import { DriveScreen } from "./_components/DriveScreen";

export const metadata: Metadata = { title: "드라이브" };

export default function Page()
{
    return <DriveScreen kind="org" />;
}
