"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { PendingText } from "@os-playground/blocks/pending";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Hash, Lock, MoreVertical, UserPlus, Users } from "@os-playground/ui/icons";

import { ChannelScreen } from "@/components/channel/ChannelScreen";
import type { ChannelItem } from "@/components/channel/MessageList";
import { TeamDetailsDialog, type TeamDetailsTab } from "@/components/teams/TeamDetailsDialog";
import { paths } from "@/lib/paths";
import { teamDetail, type TeamDetail } from "@/lib/teamsApi";

import { OpenProjectDialog } from "./OpenProjectDialog";

/**
 * 팀 채널. 팀마다 하나이고 공개면 #, 비공개면 🔒 다(12b). 코디네이터는 팀 코디네이터 에이전트이고, 아무도 부르지 않은 말은 팀 코디네이터가 스레드로 받는다.
 *
 * ⚠ 본문 사이에 팀의 일(팀을 만든 때 · 팀원이 들어온 때 · 프로젝트를 연 때)이 시스템 줄로 선다.
 * ⚠ 머리의 이름(⌄)을 누르면 팀 정보 창(정보 · 멤버 · 설정)이 열린다(Slack 의 채널 정보 창). 머리의 사람 수와 ⋮ 메뉴의 「팀원 보기」 · 「팀 설정」은 그 창의 멤버 · 설정 탭으로 바로 연다.
 *   팀원은 그 창의 멤버 탭에서 더하고 빼고 팀 코디네이터를 정한다.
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

export function TeamScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const [detail, setDetail] = useState<TeamDetail | undefined | null>(null);
    const [details, setDetails] = useState<TeamDetailsTab | null>(null);
    const [shown, setShown] = useState<TeamDetailsTab>("info");
    const [opening, setOpening] = useState(false);

    const load = useCallback((): void =>
    {
        void teamDetail(id).then((sent) => setDetail(sent.ok ? sent.value : sent.status === 404 ? undefined : null));
    }, [id]);

    useEffect(load, [load]);

    const showDetails = (tab: TeamDetailsTab): void =>
    {
        setShown(tab);
        setDetails(tab);
    };

    const missing = <EmptyState className="h-full" title="팀이 없어요" description="지워졌거나 볼 수 없는 팀이에요." action={<Button nativeButton={false} render={<Link href={paths.home()} />}>처음으로</Button>} />;

    if (detail === undefined)
    {
        return missing;
    }

    const count = detail?.members.length ?? 0;

    return (
        <>
            <ChannelScreen
                kind="team"
                id={id}
                onJoined={load}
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
                        <h2 className="flex items-center gap-2 text-[length:var(--ui-text-2xl)] font-semibold">{feed.visibility === "private" ? <Lock className="size-6 text-muted-foreground" aria-label="비공개" /> : <Hash className="size-6 text-muted-foreground" aria-hidden />}{feed.name}</h2>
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
                        <TeamDetailsDialog detail={detail} open={details !== null} initialTab={shown} onOpenChange={(next) => setDetails(next ? shown : null)} onChanged={load} onOpenProject={() => setOpening(true)} />
                        <OpenProjectDialog team={detail} open={opening} onOpenChange={setOpening} />
                    </>
                )}
        </>
    );
}
