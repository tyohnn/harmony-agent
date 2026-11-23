import { Suspense } from "react";
import type { Metadata } from "next";

import { PendingFlatRows } from "@/components/screen/Pending";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";

import { SkillReviewList } from "../_components/SkillReviewList";
import { loadReviewQueue } from "../../skills/_lib/loadSkills";
import { loadMarketReview } from "../../agents/_lib/loadAgents";

export const metadata: Metadata = { title: "심사" };

/**
 * 심사 대기(2026-11-17, 「내 앱」 목록 밑에서 옮겼다). 스토어에 올린 스킬과 마켓플레이스에 올린 에이전트(2026-11-23)를 같은 심사자(`isReviewer`)가 게시 · 통과하거나 거절한다.
 * 「앱」 제목 옆 `···` 의 「심사」에서 온다.
 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="심사" back={{ label: "내 앱", href: paths.myApps() }} width="content">
                <Suspense fallback={<ul aria-busy className="flex flex-col"><PendingFlatRows /></ul>}>
                    <Queue />
                </Suspense>
            </ScreenFrame>
        </PageTransition>
    );
}

async function Queue()
{
    const [skills, agents] = await Promise.all([loadReviewQueue(), loadMarketReview()]);

    return <SkillReviewList rows={skills} agents={agents} />;
}
