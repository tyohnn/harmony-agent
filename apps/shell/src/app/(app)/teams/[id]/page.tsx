import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { ChannelScreenPending } from "@/components/channel/ChannelScreen";

import { loadChannel, loadTeam } from "../../_lib/loadChannel";
import { TeamScreen } from "../_components/TeamScreen";

export const metadata: Metadata = { title: "팀" };

/**
 * 팀 채널. 본문 · 파일 · 팀은 서버가 읽어 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ `params` 는 `<Suspense>` 안의 `TeamChannel` 이 기다린다. 페이지에서 기다리면 정적 껍데기가 막힌다.
 * ⚠ 화면에 `key` 로 번호를 단다. 다른 팀으로 옮기면 연 탭 · 스레드 칸 · 실패 한 줄이 따라오지 않는다.
 */
export default function TeamPage({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<ChannelScreenPending kind="team" />}><TeamChannel params={params} /></Suspense></PageTransition>;
}

async function TeamChannel({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;
    const [view, team] = await Promise.all([loadChannel("team", id), loadTeam(id)]);

    return <TeamScreen key={id} id={id} view={view} team={team} />;
}
