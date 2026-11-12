"use client";

import { useState } from "react";
import Link from "next/link";

import { PendingText } from "@os-playground/blocks/pending";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Hash, MoreVertical, UserPlus, Users } from "@os-playground/ui/icons";

import { ChannelMark } from "@/components/channel/ChannelMark";
import { ChannelScreen } from "@/components/channel/ChannelScreen";
import { useRefresh } from "@/components/channel/useRefresh";
import type { ChannelItem } from "@/components/channel/MessageList";
import { TeamDetailsDialog } from "@/components/teams/TeamDetailsDialog";
import { useUrlParams } from "@/components/screen/useUrlParams";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import type { TeamDetail } from "@/lib/teamsApi";

import type { ChannelView } from "../../_lib/loadChannel";
import type { TeamDetailsTab, TeamDialogs } from "../../_lib/loadChannelDialogs";

import { OpenProjectDialog } from "./OpenProjectDialog";

/**
 * 팀 채널. 팀마다 하나이고 공개면 #, 비공개면 🔒 다(12b). 코디네이터는 팀 코디네이터 에이전트이고, 아무도 부르지 않은 말은 팀 코디네이터가 스레드로 받는다.
 *
 * ⚠ 본문 사이에 팀의 일(팀을 만든 때 · 팀원이 들어온 때 · 프로젝트를 연 때)이 시스템 줄로 선다.
 * ⚠ 머리의 이름(⌄)을 누르면 팀 정보 창(정보 · 멤버 · 설정)이 열린다(Slack 의 채널 정보 창). 머리의 사람 수와 ⋮ 메뉴의 「팀원 보기」 · 「팀 설정」은 그 창의 멤버 · 설정 탭으로 바로 연다.
 *   팀원은 그 창의 멤버 탭에서 더하고 빼고 팀 코디네이터를 정한다.
 * ⚠ 팀 정보 창은 주소(`?details=<탭>`)에도 둔다. 새로고침 · 인가 서버에서 돌아올 때 주소로 연 채 서고, 창의 값은 서버가 그 주소로 읽어 온다(`dialogs`).
 *   열고 닫힘은 이 화면의 상태가 정하고 주소는 따라 바꾼다. 이동은 늦게 끝날 수 있어, 늦게 온 이동이 사람이 닫은 창을 다시 열지 않게 한다.
 */
const systemLines = (detail: TeamDetail): ReadonlyArray<ChannelItem> => [
    { kind: "system", id: "created", at: detail.team.createdAt, icon: Users, body: "팀을 만들었어요." },
    ...detail.members.map((member): ChannelItem => ({
        kind: "system",
        id: `joined-${member.type === "user" ? member.userId : member.instanceId}`,
        at: member.joinedAt,
        icon: UserPlus,
        body: <><span className="font-medium text-foreground">{member.name}</span> 님이 팀에 들어왔어요.</>,
    })),
    ...detail.projects.map((project): ChannelItem => ({
        kind: "system",
        id: `project-${project.id}`,
        at: project.createdAt,
        icon: Hash,
        body: <><Link href={paths.project(project.id)} className="text-primary hover:underline">#{project.name}</Link> {project.origin ? "프로젝트를 열었어요." : "프로젝트에 함께해요."}</>,
    })),
];

export function TeamScreen({ id, view, team, dialogs }: { readonly id: string; readonly view: ChannelView; readonly team: Sent<TeamDetail>; readonly dialogs: TeamDialogs })
{
    const detail = team.ok ? team.value : null;
    const refresh = useRefresh();
    const setParams = useUrlParams();
    const [details, setDetails] = useState<TeamDetailsTab | undefined>(dialogs.details);
    // ⚠ 닫는 동안에도 창의 탭이 그대로 남게, 마지막으로 연 탭을 따로 든다
    const [shown, setShown] = useState<TeamDetailsTab>(dialogs.details ?? "info");
    const [opening, setOpening] = useState(false);

    const showDetails = (tab: TeamDetailsTab | undefined): void =>
    {
        if (tab !== undefined)
        {
            setShown(tab);
        }

        setDetails(tab);
        setParams({ details: tab }, { load: tab !== undefined });
    };

    const missing = <EmptyState className="h-full" title="팀이 없어요" description="지워졌거나 볼 수 없는 팀이에요." action={<Button nativeButton={false} render={<Link href={paths.home()} />}>처음으로</Button>} />;

    if (!team.ok && team.status === 404)
    {
        return missing;
    }

    const count = detail?.members.length ?? 0;

    return (
        <>
            <ChannelScreen
                kind="team"
                id={id}
                view={view}
                onTitle={() => showDetails("info")}
                members={<Button variant="ghost" size="sm" aria-label={`팀원 ${count}명`} disabled={detail === null} onClick={() => showDetails("members")}><Users data-icon="inline-start" aria-hidden />{detail === null ? <PendingText length={1} /> : count}</Button>}
                menu={
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="채널 메뉴" />}><MoreVertical aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => showDetails("members")}>팀원 보기</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setOpening(true)}>프로젝트 만들기</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => showDetails("settings")}>팀 설정</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                }
                intro={(feed) => (
                    <section aria-label="채널의 시작" className="flex flex-col gap-2 px-5 pt-8 pb-2">
                        <h2 className="flex items-center gap-2 text-[length:var(--ui-text-2xl)] font-semibold"><ChannelMark visibility={feed.visibility} className="size-6 text-muted-foreground" />{feed.name}</h2>
                        <p className="text-muted-foreground">
                            {feed.coordinator === undefined ? "팀 코디네이터를 정하면 아무도 부르지 않은 말을 팀 코디네이터가 받아요." : `아무도 부르지 않은 말은 팀 코디네이터(${feed.coordinator.name})에게 가요. 다른 팀원은 @로 불러요.`}
                        </p>
                        <div className="flex gap-2 pt-1">
                            <Button variant="outline" size="sm" disabled={detail === null} onClick={() => showDetails("members")}><UserPlus data-icon="inline-start" aria-hidden />팀원 추가</Button>
                            <Button variant="outline" size="sm" disabled={detail === null} onClick={() => setOpening(true)}>프로젝트 만들기</Button>
                        </div>
                    </section>
                )}
                system={detail === null ? [] : systemLines(detail)}
                onMissing={missing}
            />

            {detail === null
                ? null
                : (
                    <>
                        <TeamDetailsDialog
                            detail={detail}
                            values={dialogs.details === undefined ? undefined : dialogs}
                            open={details !== undefined}
                            initialTab={shown}
                            onOpenChange={(next) => showDetails(next ? shown : undefined)}
                            onChanged={refresh}
                            onOpenProject={() => setOpening(true)}
                        />
                        <OpenProjectDialog team={detail} open={opening} onOpenChange={setOpening} />
                    </>
                )}
        </>
    );
}
