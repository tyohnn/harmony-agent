import type { Metadata } from "next";

import { EmptyState } from "@os-playground/blocks/empty-state";

import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "메모리" };

/** 자리만 잡은 화면. 메모리 저장소 목록이 서면 이 파일을 바꾼다 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="메모리">
                <EmptyState title="아직 메모리 저장소가 없어요" />
            </ScreenFrame>
        </PageTransition>
    );
}
