import { Suspense } from "react";
import type { Metadata } from "next";

import { LinkDefaults } from "@/components/apps/LinkDefaults";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";

import { loadLinkDefaults } from "../_lib/loadLinkDefaults";

export const metadata: Metadata = { title: "기본 앱" };

/**
 * 앱 › 기본 앱(2026-12-09, 옛 사용자 지정 › 기본 앱. 「사용자 지정」을 걷고 「앱」 한 곳으로 합쳤다). 드라이브에서 링크나 파일을 열 때 「항상 이 앱으로 열기」로
 * 선택한 앱을 모아 보고, 잊게 한다(2026-11-06). 「앱」 제목 옆 `···` 의 「기본 앱」과 드라이브의 링크 보기에서 온다.
 * 목록은 서버가 읽고, 오는 동안에는 같은 화면의 카드 자리가 막대로 기다린다.
 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="기본 앱" back={{ label: "앱", href: paths.apps() }} width="content">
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
