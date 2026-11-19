import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { InboxList } from "@/components/inbox/InboxList";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

import { loadInbox } from "./_lib/loadInbox";

export const metadata: Metadata = { title: "받은편지함" };

/** 받은편지함. 알림과 배포된 에이전트 이름은 서버가 읽고, 오는 동안에는 막대 줄이 선 같은 화면이 기다린다 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title="받은편지함">
                <Suspense fallback={<InboxList view={null} />}>
                    <Inbox />
                </Suspense>
            </ScreenFrame>
        </PageTransition>
    );
}

async function Inbox()
{
    return <InboxList view={await loadInbox()} />;
}
