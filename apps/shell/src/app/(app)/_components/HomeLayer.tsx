"use client";

import { useState } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@os-playground/ui/components/sidebar";
import { Hash, Lock, Pencil, Plus, Search } from "@os-playground/ui/icons";

import { BrowseTeamsDialog } from "@/components/teams/BrowseTeamsDialog";
import { type ChannelRef, type DirectRow, type SidebarSections } from "@/lib/nav";
import { paths } from "@/lib/paths";

import { NavPendingRows, NavSection } from "./NavSection";

/**
 * 맨 위 겹. 조직의 사이드바다(`docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md`).
 *
 * 위에서부터 동작(새로 만들기 · 대화 찾기…), 그리고 세션 목록이 있던 자리에 「팀」(팀마다 채널 하나) · 「프로젝트」(채널의 한 갈래, 참여한 팀을 배지로) · 「다이렉트 메시지」(맨 위 하모니,
 * 그 아래 배포마다 한 줄)가 선다.
 *
 * ⚠ 루트 메뉴(누르면 2차 겹으로 들어간다)는 이 겹이 아니라 셸의 아이콘 줄에 선다(`IconNav`, Slack 의 홈 · DM · 내 활동 줄).
 * ⚠ 채널은 공개면 #, 비공개면 🔒 다(12b). 비공개 팀은 이름 뒤에 🔒 를 단다. 목록에는 들어온 사람이 볼 수 있는 팀과 채널만 선다.
 * ⚠ **DM 한 줄은 그 배포와 나의 대화 하나다**(2026-11-08). DM 세션이 있으면 그 세션으로, 없으면 그 배포에게 첫 말을 보낼 화면으로 간다.
 *    맨 위는 「나」 자리였던 하모니와의 DM 이다. 「최근 세션」 묶음은 걷었다.
 * ⚠ 「팀」 묶음 머리의 돋보기는 「팀 둘러보기」 창(`BrowseTeamsDialog`)을 연다. 창의 상태는 이 겹이 쥔다.
 * ⚠ 목록이 오기 전(`sections` 가 없을 때)에는 묶음의 이름만 서고, 묶음마다 막대 줄이 선다(`NavPendingRows`).
 */
const BADGES = 2;

/** 사이드바 줄 앞의 둥근 네모 얼굴. 팀과 배포는 이름의 첫 글자다 */
function Initial({ name }: { readonly name: string })
{
    return <span aria-hidden className="flex size-4 shrink-0 items-center justify-center rounded-sm bg-sidebar-accent text-[length:var(--ui-text-xs)] font-semibold text-sidebar-foreground">{name.slice(0, 1)}</span>;
}

function Waiting()
{
    return <span aria-label="승인을 기다려요" className="ml-auto size-2 shrink-0 rounded-full bg-primary" />;
}

/** DM 한 줄. 그 배포와 나의 DM 세션으로 가고, 없으면 그 배포에게 첫 말을 보낼 화면으로 간다 */
function DirectItem({ direct, active }: { readonly direct: DirectRow; readonly active: boolean })
{
    return (
        <SidebarMenuItem>
            <SidebarMenuButton render={<Link href={direct.dmSessionId === undefined ? paths.sessionsAs(direct.id) : paths.session(direct.dmSessionId)} />} isActive={active}>
                <Initial name={direct.name} />
                <span className="truncate">{direct.name}</span>
                {direct.waiting ? <Waiting /> : null}
            </SidebarMenuButton>
        </SidebarMenuItem>
    );
}

export function HomeLayer({ pathname, current, activeSession, sections, onSearch, onCreateTeam, onCreateProject }: {
    readonly pathname: string;
    readonly current: ChannelRef | undefined;
    readonly activeSession: string | undefined;
    readonly sections: SidebarSections | undefined;
    /** 비우면 단추가 막힌다(목록이 오기 전) */
    readonly onSearch?: () => void;
    readonly onCreateTeam?: () => void;
    readonly onCreateProject?: () => void;
})
{
    const isActive = (direct: DirectRow): boolean => direct.dmSessionId !== undefined && direct.dmSessionId === activeSession;
    const [browsing, setBrowsing] = useState(false);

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

            <NavSection label="프로젝트" action={<Button variant="ghost" size="icon-xs" aria-label="프로젝트 만들기" onClick={onCreateProject} disabled={onCreateProject === undefined}><Plus aria-hidden /></Button>}>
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
                        {sections.channels.length === 0 ? <li className="px-2 py-1 text-[length:var(--ui-text-xs)] text-muted-foreground">팀에서 프로젝트를 열면 여기에 생겨요.</li> : null}
                        </>
                    )}
            </NavSection>

            <NavSection label="다이렉트 메시지">
                {sections === undefined
                    ? <NavPendingRows />
                    : (
                        <>
                        {sections.me === undefined ? null : <DirectItem direct={sections.me} active={isActive(sections.me)} />}
                        {sections.directs.map((direct) => <DirectItem key={direct.id} direct={direct} active={isActive(direct)} />)}
                        </>
                    )}
            </NavSection>
            <BrowseTeamsDialog open={browsing} onOpenChange={setBrowsing} {...(onCreateTeam === undefined ? {} : { onCreate: onCreateTeam })} />
        </div>
    );
}
