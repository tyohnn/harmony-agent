import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { ConnectionList } from "@/components/apps/ConnectionList";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "내 연결" };

/**
 * 앱 › 내 연결. 사람이 자기 이름으로 맺는 앱의 연결이다. 그 사람과 에이전트가 나누는 대화(DM · 최근 세션)에서만 쓰이고 채널에는 실리지 않는다.
 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="내 연결">
                <ConnectionList target="me" note="내 연결은 나와 에이전트의 대화에서만 써요. 채널에서는 쓰지 않아요." />
            </ScreenFrame>
        </PageTransition>
    );
}
