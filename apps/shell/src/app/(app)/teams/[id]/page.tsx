import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { ChannelScreenPending } from "@/components/channel/ChannelScreen";

import { TeamScreen } from "../_components/TeamScreen";

export const metadata: Metadata = { title: "팀" };

/** 팀 채널. ⚠ `params` 는 기다리지 않고 넘긴다. 화면이 `use()` 로 읽어 정적 껍데기가 막히지 않는다 */
export default function TeamPage({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<ChannelScreenPending kind="team" />}><TeamScreen params={params} /></Suspense></PageTransition>;
}
