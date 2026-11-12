import { Suspense } from "react";
import type { Metadata } from "next";

import { PermissionsScreen } from "@/components/permissions/PermissionsScreen";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

import { loadPermissionRules } from "./_lib/loadPermissionRules";

export const metadata: Metadata = { title: "항상 허용한 것" };

/** 항상 허용한 규칙. 서버가 읽고, 오는 동안에는 막대가 선 같은 화면이 기다린다 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="항상 허용한 것">
                <Suspense fallback={<PermissionsScreen view={null} />}>
                    <Rules />
                </Suspense>
            </ScreenFrame>
        </PageTransition>
    );
}

async function Rules()
{
    return <PermissionsScreen view={await loadPermissionRules()} />;
}
