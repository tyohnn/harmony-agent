import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { AppsTabs } from "@/components/apps/AppsTabs";
import { LinkDefaults } from "@/components/apps/LinkDefaults";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "기본 앱" };

/**
 * 앱 › 기본 앱(위 탭 `AppsTabs`). 드라이브에서 링크나 파일을 열 때 「항상 이 앱으로 열기」로 고른 앱을 모아 보고, 잊게 한다(2026-11-06).
 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="기본 앱" toolbar={<AppsTabs />}>
                <LinkDefaults />
            </ScreenFrame>
        </PageTransition>
    );
}
