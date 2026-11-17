import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { LinkDefaults } from "@/components/apps/LinkDefaults";

import { loadLinkDefaults } from "@/app/(app)/apps/_lib/loadLinkDefaults";

export const metadata: Metadata = { title: "기본 앱" };

/**
 * 사용자 지정 › 기본 앱(탭, 2026-11-17 에 「앱」 위 탭에서 옮겼다, 옛 `/apps/defaults` 는 `redirects` 가 보낸다). 드라이브에서 링크나 파일을 열 때 「항상 이 앱으로 열기」로 선택한 앱을 모아 보고, 잊게 한다(2026-11-06).
 * 목록은 서버가 읽고, 오는 동안에는 같은 화면의 카드 자리가 막대로 기다린다.
 */
export default function Page()
{
    return (
        <PageTransition>
            <Suspense fallback={<LinkDefaults rows={null} />}>
                <Defaults />
            </Suspense>
        </PageTransition>
    );
}

async function Defaults()
{
    return <LinkDefaults rows={await loadLinkDefaults()} />;
}
