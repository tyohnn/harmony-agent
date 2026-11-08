import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { TeamSettings, TeamSettingsPending } from "../../_components/TeamSettings";

export const metadata: Metadata = { title: "팀 설정" };

/** 팀 설정. ⚠ `params` 는 기다리지 않고 넘긴다. 화면이 `use()` 로 읽어 정적 껍데기가 막히지 않는다 */
export default function TeamSettingsPage({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<TeamSettingsPending />}><TeamSettings params={params} /></Suspense></PageTransition>;
}
