import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { ChannelScreenPending } from "@/components/channel/ChannelScreen";
import { ProjectScreen } from "../_components/ProjectScreen";

export const metadata: Metadata = { title: "프로젝트" };

/**
 * 프로젝트 하나. 가운데에 코디네이터의 대화, 오른쪽에 스레드 칸이 선다.
 *
 * ⚠ `params` 를 여기서 기다리지 않고 약속 그대로 넘긴다(`cacheComponents`).
 */
export default function ProjectPage({ params }: { readonly params: Promise<{ id: string }> })
{
    return (
        <PageTransition>
            <Suspense fallback={<ChannelScreenPending kind="project" />}>
                <ProjectScreen params={params} />
            </Suspense>
        </PageTransition>
    );
}
