"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@os-playground/ui/components/sidebar";
import { Plus, Search } from "@os-playground/ui/icons";

import { ChannelMark } from "@/components/channel/ChannelMark";
import { HarmonyFace } from "@/components/harmony/HarmonyFace";
import { BrowseTeamsDialog } from "@/components/teams/BrowseTeamsDialog";
import { sidebarMood } from "@/lib/harmonyFace";
import { type ChannelRef, type DirectRow, type SidebarSections } from "@/lib/nav";
import { paths } from "@/lib/paths";

import { NavPendingRows, NavSection } from "./NavSection";

/**
 * 맨 위 겹. 조직의 사이드바다(`docs/decisions/2026-11-05-사이드바는-조직-먼저-루트-메뉴와-팀-채널-DM-으로-짠다.md`).
 *
 * 위에서부터 세션 찾기…, 「다이렉트 메시지」(맨 위가 하모니, 그다음 배포마다 한 줄), 「팀」(팀마다 채널 하나) · 「프로젝트」(채널의 한 종류,
 * 참여한 팀을 배지로)가 선다(2026-11-11).
 *
 * ⚠ 루트 메뉴(누르면 2차 겹으로 들어간다)는 이 겹이 아니라 셸의 아이콘 줄에 선다(`IconNav`, Slack 의 홈 · DM · 내 활동 줄).
 * ⚠ 채널은 공개면 #, 비공개면 🔒 다(12b). 팀도 채널처럼 줄 앞에 같은 표시를 단다. 목록에는 들어온 사람이 볼 수 있는 팀과 채널만 선다.
 * ⚠ 「다이렉트 메시지」의 「+」(DM 만들기)는 에이전트 배포하기 대화 상자를 열고, 배포하면 그 배포에게 첫 메시지를 보낼 화면으로 간다(2026-11-11).
 * ⚠ **DM 한 줄은 그 배포와 나의 대화 하나다**(2026-11-08). DM 세션이 있으면 그 세션으로, 없으면 그 배포에게 첫 메시지를 보낼 화면으로 간다.
 *    「다이렉트 메시지」 그룹이 사이드바의 첫 그룹이고, 그 맨 위 줄이 하모니와의 DM 이다(2026-11-11, 2026-11-10 의 「사이드바 맨 위 한 줄」을 바꿨다).
 *    하모니가 목록에 없으면 그 줄은 서지 않는다. 「최근 세션」 그룹은 뺐다.
 * ⚠ 「팀」 그룹 헤더의 돋보기는 「팀 둘러보기」 다이얼로그(`BrowseTeamsDialog`)를 연다. 다이얼로그의 상태는 이 겹이 쥔다.
 * ⚠ 목록이 오기 전(`sections` 가 없을 때)에는 패키지의 이름만 서고, 그룹마다 막대 줄이 선다(`NavPendingRows`).
 */
const BADGES = 2;

/** 사이드바 줄 앞의 둥근 네모 얼굴. 배포는 이름의 첫 글자다 */
function Initial({ name }: { readonly name: string })
{
    return <span aria-hidden className="flex size-4 shrink-0 items-center justify-center rounded-sm bg-sidebar-accent text-[length:var(--ui-text-xs)] font-semibold text-sidebar-foreground">{name.slice(0, 1)}</span>;
}

function Waiting()
{
    return <span aria-label="승인을 기다려요" className="ml-auto size-2 shrink-0 rounded-full bg-primary" />;
}

/** DM 한 줄의 프레임. 그 배포와 나의 DM 세션으로 가고, 없으면 그 배포에게 첫 메시지를 보낼 화면으로 간다 */
function DirectLink({ direct, active, face }: { readonly direct: DirectRow; readonly active: boolean; readonly face: ReactNode })
{
    return (
        <SidebarMenuItem>
            <SidebarMenuButton render={<Link href={direct.dmSessionId === undefined ? paths.sessionsAs(direct.id) : paths.session(direct.dmSessionId)} />} isActive={active}>
                {face}
                <span className="truncate">{direct.name}</span>
                {direct.waiting ? <Waiting /> : null}
            </SidebarMenuButton>
        </SidebarMenuItem>
    );
}

/** 「다이렉트 메시지」 패키지의 한 줄 */
function DirectItem({ direct, active }: { readonly direct: DirectRow; readonly active: boolean })
{
    return <DirectLink direct={direct} active={active} face={<Initial name={direct.name} />} />;
}

/** 「다이렉트 메시지」 그룹 맨 위의 하모니와의 DM 한 줄(2026-11-11). 얼굴은 두 물방울이고 그 DM 의 상태로 표정을 바꾼다 */
function HarmonyItem({ direct, active }: { readonly direct: DirectRow; readonly active: boolean })
{
    return <DirectLink direct={direct} active={active} face={<HarmonyFace mood={sidebarMood(direct)} size={16} />} />;
}

/** 목록이 오기 전의 하모니 줄. 조직마다 하모니가 있으므로 같은 위치에 같은 얼굴과 막대를 세워 줄이 밀리지 않게 한다 */
function HarmonyPending()
{
    return (
        <SidebarMenuItem aria-hidden>
            <SidebarMenuButton render={<div />} className="pointer-events-none">
                <HarmonyFace size={16} />
                <span data-slot="skeleton" className="cn-skeleton h-3 w-12 animate-pulse rounded-sm" />
            </SidebarMenuButton>
        </SidebarMenuItem>
    );
}

export function HomeLayer({ current, activeSession, sections, onSearch, onCreateDm, onCreateTeam, onCreateProject }: {
    readonly current: ChannelRef | undefined;
    readonly activeSession: string | undefined;
    readonly sections: SidebarSections | undefined;
    /** 비우면 버튼이 막힌다(목록이 오기 전) */
    readonly onSearch?: () => void;
    /** 「다이렉트 메시지」의 「+」. 에이전트 배포하기 대화 상자를 연다(2026-11-11) */
    readonly onCreateDm?: () => void;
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
                    <SidebarMenuButton onClick={onSearch} disabled={onSearch === undefined} className="text-muted-foreground">
                        <Search aria-hidden />
                        <span>세션 찾기…</span>
                        <kbd className="ml-auto text-[length:var(--ui-text-xs)]">⌘K</kbd>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>

            <NavSection label="다이렉트 메시지" action={<Button variant="ghost" size="icon-xs" aria-label="DM 만들기" onClick={onCreateDm} disabled={onCreateDm === undefined}><Plus aria-hidden /></Button>}>
                {sections === undefined
                    ? (
                        <>
                        <HarmonyPending />
                        <NavPendingRows />
                        </>
                    )
                    : (
                        <>
                        {sections.harmony === undefined ? null : <HarmonyItem direct={sections.harmony} active={isActive(sections.harmony)} />}
                        {sections.directs.map((direct) => <DirectItem key={direct.id} direct={direct} active={isActive(direct)} />)}
                        </>
                    )}
            </NavSection>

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
                                    <ChannelMark visibility={team.closed ? "private" : "public"} />
                                    <span className="truncate">{team.name}</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ))}
                        {sections.teams.length === 0 ? <li className="px-2 py-1 text-[length:var(--ui-text-xs)] text-muted-foreground">아직 팀이 없어요.</li> : null}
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
                            const shown = channel.teams.slice(0, BADGES);

                            return (
                                <SidebarMenuItem key={channel.id}>
                                    <SidebarMenuButton render={<Link href={paths.project(channel.id)} />} isActive={current?.kind === "project" && current.id === channel.id}>
                                        <ChannelMark visibility={channel.closed ? "private" : "public"} />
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
                        {sections.channels.length === 0 ? <li className="px-2 py-1 text-[length:var(--ui-text-xs)] text-muted-foreground">아직 프로젝트가 없어요.</li> : null}
                        </>
                    )}
            </NavSection>

            <BrowseTeamsDialog open={browsing} onOpenChange={setBrowsing} {...(onCreateTeam === undefined ? {} : { onCreate: onCreateTeam })} />
        </div>
    );
}
