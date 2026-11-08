import type { Metadata } from "next";

import { EmptyState } from "@os-playground/blocks/empty-state";

import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "자격 증명 금고" };

/** 자리만 잡은 화면. 자격 증명 금고 목록이 서면 이 파일을 바꾼다 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="자격 증명 금고">
                <EmptyState title="아직 금고가 없어요" />
            </ScreenFrame>
        </PageTransition>
    );
}
