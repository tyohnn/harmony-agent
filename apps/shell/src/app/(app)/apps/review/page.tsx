import { Suspense } from "react";
import type { Metadata } from "next";

import { PendingFlatRows } from "@/components/screen/Pending";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";

import { SkillReviewList } from "../_components/SkillReviewList";
import { loadReviewQueue } from "../../skills/_lib/loadSkills";

export const metadata: Metadata = { title: "스킬 심사" };

/**
 * 스킬의 심사 대기(2026-11-17, 「내 앱」 목록 밑에서 옮겼다). 스토어에 올린 스킬을 심사자가 게시하거나 거절한다. 「앱」 제목 옆 `···` 에서 온다.
 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="스킬 심사" back={{ label: "내 앱", href: paths.myApps() }} width="content">
                <Suspense fallback={<ul aria-busy className="flex flex-col"><PendingFlatRows /></ul>}>
                    <Queue />
                </Suspense>
            </ScreenFrame>
        </PageTransition>
    );
}

async function Queue()
{
    return <SkillReviewList rows={await loadReviewQueue()} />;
}
