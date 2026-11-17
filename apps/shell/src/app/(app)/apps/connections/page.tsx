import { Suspense } from "react";
import type { Metadata } from "next";

import { MyConnectors } from "@/components/apps/MyConnectors";
import { PendingFlatRows } from "@/components/screen/Pending";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";

import { loadMyConnectors } from "../_lib/loadConnectors";

export const metadata: Metadata = { title: "내 연결" };

/**
 * 「내 연결」(2026-11-17, 「내 앱」 목록 밑에서 옮겼다). 설치한 커넥터의 표(조직 연결 · 내 연결)와 「앱 연결」 목록(내 연결 · 에이전트 계정)이다.
 * 「앱」 제목 옆 `···` · 커넥터 상세의 `···` · 앱 화면의 「커넥터 열기」가 여기로 온다. 머리는 미리 서고 값 자리만 `<Suspense>` 안에서 기다린다.
 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="내 연결" back={{ label: "내 앱", href: paths.myApps() }} width="content">
                <Suspense fallback={<ul aria-busy className="flex flex-col"><PendingFlatRows /></ul>}>
                    <Connections />
                </Suspense>
            </ScreenFrame>
        </PageTransition>
    );
}

async function Connections()
{
    return <MyConnectors view={await loadMyConnectors()} />;
}
