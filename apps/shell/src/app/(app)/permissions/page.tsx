import type { Metadata } from "next";

import { PermissionsScreen } from "@/components/permissions/PermissionsScreen";
import { PageTransition } from "@/components/screen/PageTransition";

export const metadata: Metadata = { title: "항상 허용한 것" };

export default function Page()
{
    return <PageTransition><PermissionsScreen /></PageTransition>;
}
