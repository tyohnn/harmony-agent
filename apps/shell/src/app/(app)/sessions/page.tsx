import type { Metadata } from "next";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Terminal } from "@os-playground/ui/icons";

export const metadata: Metadata = { title: "세션" };

/**
 * 세션 화면. 1단계에서 새 세션의 입력칸과 세션 하나의 대화가 이 자리에 선다.
 */
export default function SessionsPage()
{
    return (
        <EmptyState
            media={<Terminal />}
            title="아직 세션이 없어요"
            description="새 세션을 열면 에이전트가 본보기 저장소에서 일을 시작해요."
        />
    );
}
