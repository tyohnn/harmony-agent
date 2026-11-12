import { Suspense } from "react";
import type { Metadata } from "next";

import { MembersScreen } from "@/components/org/MembersScreen";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

import { loadMembers } from "./_lib/loadMembers";

export const metadata: Metadata = { title: "멤버" };

/** 조직의 구성원. 목록과 공유 정책은 서버가 읽고, 오는 동안에는 막대 줄이 선 같은 화면이 기다린다 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="멤버">
                <Suspense fallback={<MembersScreen view={null} />}>
                    <Members />
                </Suspense>
            </ScreenFrame>
        </PageTransition>
    );
}

async function Members()
{
    return <MembersScreen view={await loadMembers()} />;
}
