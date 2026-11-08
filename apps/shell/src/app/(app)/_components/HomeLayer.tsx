"use client";

import { useState } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@os-playground/ui/components/collapsible";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem } from "@os-playground/ui/components/sidebar";
import { ChevronDown, ChevronRight, Hash, Lock, Pencil, Plus, Search } from "@os-playground/ui/icons";

import { BrowseTeamsDialog } from "@/components/teams/BrowseTeamsDialog";
import { layerOf, type ChannelRef, type SidebarSections } from "@/lib/nav";
import { navigation, paths } from "@/lib/paths";

import { NavPendingRows, NavSection } from "./NavSection";

/**
 * 맨 위 겹. 조직의 사이드바다(`docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md`).
 *
 * 위에서부터 동작(새로 만들기 · 대화 찾기…), 루트 메뉴(에이전트 · 팀 · 앱 · 드라이브, 누르면 2차 겹으로 들어간다), 그리고 세션 목록이
 * 있던 자리에 「팀」(팀마다 채널 하나) · 「채널」(프로젝트, 참여한 팀을 배지로) · 「다이렉트 메시지」(배포마다 한 줄, 맨 아래 접힌
 * 「최근 세션」)가 선다.
 *
 * ⚠ 채널은 공개면 #, 비공개면 🔒 다(12b). 비공개 팀은 이름 뒤에 🔒 를 단다. 목록에는 들어온 사람이 볼 수 있는 팀과 채널만 선다.
 * ⚠ 배포와의 DM 은 그 배포와 채널 밖에서 나눈 마지막 세션으로 가고, 세션이 없으면 그 배포로 새 세션을 연다. 「나」는 배포 없는 새 세션이다.
 * ⚠ 「최근 세션」은 접혀 선다. 지금 보는 세션이 그 안에 있으면 펴서 선다.
 * ⚠ 「팀」 묶음 머리의 돋보기는 「팀 둘러보기」 창(`BrowseTeamsDialog`)을 연다. 창의 상태는 이 겹이 쥔다.
 * ⚠ 목록이 오기 전(`sections` 가 없을 때)에는 묶음의 이름과 「나」는 그대로 서고, 묶음마다 막대 줄이 선다(`NavPendingRows`).
 */
const BADGES = 2;

/** 루트 메뉴로 들어가는 링크가 싣는 갈래. 사이드바의 새 겹이 오른쪽에서 들어온다(`SideNav`) */
const LAYER_IN = ["layer-in"];

/** 사이드바 줄 앞의 둥근 네모 얼굴. 팀과 배포는 이름의 첫 글자다 */
function Initial({ name }: { readonly name: string })
{
    return <span aria-hidden className="flex size-4 shrink-0 items-center justify-center rounded-sm bg-sidebar-accent text-[length:var(--ui-text-xs)] font-semibold text-sidebar-foreground">{name.slice(0, 1)}</span>;
}

function Waiting()
{
    return <span aria-label="승인을 기다려요" className="ml-auto size-2 shrink-0 rounded-full bg-primary" />;
}

export function HomeLayer({ pathname, current, activeSession, sections, onSearch, onCreateTeam }: {
    readonly pathname: string;
    readonly current: ChannelRef | undefined;
    readonly activeSession: string | undefined;
    readonly sections: SidebarSections | undefined;
    /** 비우면 단추가 막힌다(목록이 오기 전) */
    readonly onSearch?: () => void;
    readonly onCreateTeam?: () => void;
})
{
    const activeDirect = sections?.directs.find((direct) => direct.lastSessionId !== undefined && direct.lastSessionId === activeSession)?.id;
    const recentActive = sections?.recent.some((session) => session.id === activeSession) ?? false;
    const [recentOpen, setRecentOpen] = useState(false);
    const [browsing, setBrowsing] = useState(false);
    const layer = layerOf(pathname);

    return (
        <div data-slot="home-layer" className="flex flex-col">
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton render={<Link href={paths.sessions()} />} isActive={pathname === paths.sessions()}>
                        <Pencil aria-hidden />
                        <span>새로 만들기</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                    <SidebarMenuButton onClick={onSearch} disabled={onSearch === undefined} className="text-muted-foreground">
                        <Search aria-hidden />
                        <span>대화 찾기…</span>
                        <kbd className="ml-auto text-[length:var(--ui-text-xs)]">⌘K</kbd>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>

            <SidebarMenu aria-label="루트 메뉴" className="mt-3">
                {navigation.roots.map((item) => (
                    <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton render={<Link href={item.href} transitionTypes={LAYER_IN} />} isActive={item.root === layer}>
                            <item.icon aria-hidden />
                            <span>{item.label}</span>
                            <ChevronRight className="ml-auto text-muted-foreground" aria-hidden />
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                ))}
            </SidebarMenu>

            <NavSection label="팀" action={
                <>
                    <Button variant="ghost" size="icon-xs" aria-label="팀 둘러보기" onClick={() => setBrowsing(true)}><Search aria-hidden /></Button>
                    <Button variant="ghost" size="icon-xs" aria-label="팀 만들기" onClick={onCreateTeam} disabled={onCreateTeam === undefined}><Plus aria-hidden /></Button>
                </>
            }>
                {sections === undefined
                    ? <NavPendingRows />
                    : (
                        <>
                        {sections.teams.map((team) => (
                            <SidebarMenuItem key={team.id}>
                                <SidebarMenuButton render={<Link href={paths.team(team.id)} />} isActive={current?.kind === "team" && current.id === team.id}>
                                    <Initial name={team.name} />
                                    <span className="truncate">{team.name}</span>
                                    {team.closed ? <Lock aria-label="비공개" className="ml-auto text-muted-foreground" /> : null}
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ))}
                        {sections.teams.length === 0 ? <li className="px-2 py-1 text-[length:var(--ui-text-xs)] text-muted-foreground">팀을 만들면 팀 채널이 생겨요.</li> : null}
                        </>
                    )}
            </NavSection>

            <NavSection label="채널" action={<Button variant="ghost" size="icon-xs" aria-label="프로젝트 목록" nativeButton={false} render={<Link href={paths.projects()} />}><Plus aria-hidden /></Button>}>
                {sections === undefined
                    ? <NavPendingRows />
                    : (
                        <>
                        {sections.channels.map((channel) =>
                        {
                            const Mark = channel.closed ? Lock : Hash;
                            const shown = channel.teams.slice(0, BADGES);

                            return (
                                <SidebarMenuItem key={channel.id}>
                                    <SidebarMenuButton render={<Link href={paths.project(channel.id)} />} isActive={current?.kind === "project" && current.id === channel.id}>
                                        <Mark aria-hidden />
                                        <span className="min-w-0 truncate">{channel.name}</span>
                                        <span className="ml-auto flex shrink-0 gap-1" aria-label={channel.teams.length === 0 ? undefined : `참여한 팀 ${channel.teams.map((team) => team.name).join(", ")}`}>
                                            {shown.map((team) => (
                                                <span key={team.id} aria-hidden className="max-w-16 truncate rounded-sm border border-sidebar-border px-1 text-[length:var(--ui-text-xs)] leading-4 text-muted-foreground">{team.name}</span>
                                            ))}
                                            {channel.teams.length > BADGES ? <span aria-hidden className="text-[length:var(--ui-text-xs)] leading-4 text-muted-foreground">+{channel.teams.length - BADGES}</span> : null}
                                        </span>
                                    </SidebarMenuButton>
                                </SidebarMenuItem>
                            );
                        })}
                        {sections.channels.length === 0 ? <li className="px-2 py-1 text-[length:var(--ui-text-xs)] text-muted-foreground">팀 채널에서 프로젝트를 열면 여기에 생겨요.</li> : null}
                        </>
                    )}
            </NavSection>

            <NavSection label="다이렉트 메시지">
                <SidebarMenuItem>
                    <SidebarMenuButton render={<Link href={paths.sessions()} />}>
                        <Initial name="나" />
                        <span className="truncate">나</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
                {sections === undefined
                    ? <NavPendingRows />
                    : (
                        <>
                        {sections.directs.map((direct) => (
                            <SidebarMenuItem key={direct.id}>
                                <SidebarMenuButton
                                    render={<Link href={direct.lastSessionId === undefined ? paths.sessionsAs(direct.id) : paths.session(direct.lastSessionId)} />}
                                    isActive={direct.id === activeDirect}
                                >
                                    <Initial name={direct.name} />
                                    <span className="truncate">{direct.name}</span>
                                    {direct.waiting ? <Waiting /> : null}
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ))}
                        {sections.recent.length === 0
                            ? null
                            : (
                                <Collapsible open={recentOpen || recentActive} onOpenChange={setRecentOpen} render={<SidebarMenuItem />}>
                                    <CollapsibleTrigger render={<SidebarMenuButton className="text-muted-foreground" />}>
                                        <ChevronDown aria-hidden className={recentOpen || recentActive ? "" : "-rotate-90"} />
                                        <span>최근 세션</span>
                                        <span className="ml-auto text-[length:var(--ui-text-xs)]">{sections.recent.length}</span>
                                    </CollapsibleTrigger>
                                    <CollapsibleContent>
                                        <SidebarMenuSub aria-label="최근 세션">
                                            {sections.recent.map((session) => (
                                                <SidebarMenuSubItem key={session.id}>
                                                    <SidebarMenuSubButton render={<Link href={paths.session(session.id)} />} isActive={session.id === activeSession}>
                                                        <span className="truncate">{session.title}</span>
                                                    </SidebarMenuSubButton>
                                                </SidebarMenuSubItem>
                                            ))}
                                        </SidebarMenuSub>
                                    </CollapsibleContent>
                                </Collapsible>
                            )}
                        </>
                    )}
            </NavSection>
            <BrowseTeamsDialog open={browsing} onOpenChange={setBrowsing} {...(onCreateTeam === undefined ? {} : { onCreate: onCreateTeam })} />
        </div>
    );
}
