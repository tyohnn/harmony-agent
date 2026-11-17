import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { AppsBar } from "@/components/apps/AppsTabs";
import { LinkDefaults } from "@/components/apps/LinkDefaults";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

import { loadLinkDefaults } from "../_lib/loadLinkDefaults";

export const metadata: Metadata = { title: "기본 앱" };

/**
 * 앱 › 기본 앱(위 탭 `AppsBar`). 드라이브에서 링크나 파일을 열 때 「항상 이 앱으로 열기」로 선택한 앱을 모아 보고, 잊게 한다(2026-11-06).
 * 목록은 서버가 읽고, 오는 동안에는 같은 화면의 카드 영역이 막대로 기다린다.
 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="기본 앱" toolbar={<AppsBar />}>
                <Suspense fallback={<LinkDefaults rows={null} />}>
                    <Defaults />
                </Suspense>
            </ScreenFrame>
        </PageTransition>
    );
}

async function Defaults()
{
    return <LinkDefaults rows={await loadLinkDefaults()} />;
}
