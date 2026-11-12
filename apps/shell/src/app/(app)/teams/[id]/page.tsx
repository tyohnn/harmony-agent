import { Suspense } from "react";
import type { Metadata } from "next";

import { openedFrom } from "@/lib/driveOpen";
import { paramsOf } from "@/lib/urlState";

import { PageTransition } from "@/components/screen/PageTransition";
import { ChannelScreenPending } from "@/components/channel/ChannelScreen";

import { loadChannel, loadTeam } from "../../_lib/loadChannel";
import { loadTeamDialogs } from "../../_lib/loadChannelDialogs";
import { TeamScreen } from "../_components/TeamScreen";

export const metadata: Metadata = { title: "팀" };

/**
 * 팀 채널. 본문 · 파일 · 팀 · 연 팀 정보 창(`?details=`)의 값은 서버가 읽어 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ `params` 는 `<Suspense>` 안의 `TeamChannel` 이 기다린다. 페이지에서 기다리면 정적 껍데기가 막힌다.
 * ⚠ 화면에 `key` 로 번호를 단다. 다른 팀으로 옮기면 연 탭 · 스레드 칸 · 실패 한 줄이 따라오지 않는다.
 */
export default function TeamPage({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    return <PageTransition><Suspense fallback={<ChannelScreenPending kind="team" />}><TeamChannel params={params} searchParams={searchParams} /></Suspense></PageTransition>;
}

async function TeamChannel({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    const [{ id }, search] = await Promise.all([params, searchParams]);
    const query = paramsOf(search);
    const [view, team, dialogs] = await Promise.all([loadChannel("team", id, openedFrom(query)), loadTeam(id), loadTeamDialogs(id, query)]);

    return <TeamScreen key={id} id={id} view={view} team={team} dialogs={dialogs} />;
}
