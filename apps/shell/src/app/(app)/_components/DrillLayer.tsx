"use client";

import Link from "next/link";

import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@os-playground/ui/components/sidebar";
import { ArrowLeft, Bot, Folder, Hash, MessageSquare, Settings } from "@os-playground/ui/icons";

import { activeHref, type Root } from "@/lib/nav";
import { navigation, paths, type NavItem } from "@/lib/paths";

import { NavPendingRows, NavSection } from "./NavSection";

/**
 * 들어간 겹의 사이드바. Claude Console · Vercel 의 사이드바를 따른다(화면 사진): 「← 에이전트」, 작업 공간 고르기(「Default」),
 * 그 루트 메뉴의 하위 메뉴. 계정 자리는 셸이 맨 아래에 둔다.
 *
 * ⚠ 「←」는 주소를 바꾸지 않고 사이드바만 맨 위 겹으로 돌린다. 보던 화면은 그대로다.
 * ⚠ 작업 공간은 지금 하나(「Default」)다. 조직에 작업 공간이 여럿이 되면 이 칸이 고른다.
 * ⚠ 팀 겹은 팀마다 팀 설정이, 드라이브 겹은 팀 공간 · 프로젝트 공간 · 에이전트 공간(배포마다) · 다이렉트 메시지(배포마다 나와 그 배포의 DM 공간)가
 *    메뉴 아래에 더 선다. DM 공간은 주소에 사람 번호가 없어 들어온 사람의 것만 연다(2026-11-06).
 * ⚠ 목록이 오기 전(`lists` 가 없을 때)에는 겹의 메뉴는 그대로 서고, 목록으로 서는 묶음 자리에 첫 묶음 하나가 막대 줄로 선다.
 */
interface Named
{
    readonly id: string;
    readonly name: string;
}

const TITLES: Readonly<Record<Root, string>> = { agents: "에이전트", teams: "팀", apps: "앱", skills: "스킬", drive: "드라이브" };

function Menu({ items, active }: { readonly items: ReadonlyArray<NavItem>; readonly active: string | undefined })
{
    return (
        <>
            {items.map((item) => (
                <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton render={<Link href={item.href} />} isActive={item.href === active}>
                        <item.icon aria-hidden />
                        <span className="truncate">{item.label}</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            ))}
        </>
    );
}

const NONE: ReadonlyArray<Named> = [];

export function DrillLayer({ root, pathname, lists, onBack }: {
    readonly root: Root;
    readonly pathname: string;
    readonly lists: { readonly teams: ReadonlyArray<Named>; readonly projects: ReadonlyArray<Named>; readonly deployments: ReadonlyArray<Named> } | undefined;
    /** 비우면 단추가 막힌다(목록이 오기 전) */
    readonly onBack?: () => void;
})
{
    const { teams, projects, deployments } = lists ?? { teams: NONE, projects: NONE, deployments: NONE };
    const teamItems: ReadonlyArray<NavItem> = teams.map((team) => ({ label: team.name, href: paths.teamSettings(team.id), icon: Settings }));
    const teamSpaces: ReadonlyArray<NavItem> = teams.map((team) => ({ label: team.name, href: paths.driveSpace({ kind: "team", teamId: team.id }), icon: Folder }));
    const projectSpaces: ReadonlyArray<NavItem> = projects.map((project) => ({ label: project.name, href: paths.driveSpace({ kind: "project", projectId: project.id }), icon: Hash }));
    const agentSpaces: ReadonlyArray<NavItem> = deployments.map((deployment) => ({ label: deployment.name, href: paths.driveSpace({ kind: "agent", instanceId: deployment.id }), icon: Bot }));
    const directSpaces: ReadonlyArray<NavItem> = deployments.map((deployment) => ({ label: deployment.name, href: paths.driveDm(deployment.id), icon: MessageSquare }));
    const items = navigation[root];
    const active = activeHref([...items, ...teamItems, ...teamSpaces, ...projectSpaces, ...agentSpaces, ...directSpaces], pathname);

    return (
        <div data-slot="drill-layer" className="flex flex-col gap-2">
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton onClick={onBack} disabled={onBack === undefined} className="font-semibold">
                        <ArrowLeft aria-hidden />
                        <span>{TITLES[root]}</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>
            <NativeSelect aria-label="작업 공간" size="sm" className="w-full" defaultValue="default">
                <NativeSelectOption value="default">Default</NativeSelectOption>
            </NativeSelect>
            <SidebarMenu aria-label={`${TITLES[root]} 메뉴`}>
                <Menu items={items} active={active} />
            </SidebarMenu>
            {lists === undefined && root === "teams" ? <NavSection label="팀 설정"><NavPendingRows /></NavSection> : null}
            {lists === undefined && root === "drive" ? <NavSection label="팀 공간"><NavPendingRows /></NavSection> : null}
            {root === "teams" && teamItems.length > 0 ? <NavSection label="팀 설정"><Menu items={teamItems} active={active} /></NavSection> : null}
            {root === "drive" && teamSpaces.length > 0 ? <NavSection label="팀 공간"><Menu items={teamSpaces} active={active} /></NavSection> : null}
            {root === "drive" && projectSpaces.length > 0 ? <NavSection label="프로젝트 공간"><Menu items={projectSpaces} active={active} /></NavSection> : null}
            {root === "drive" && agentSpaces.length > 0 ? <NavSection label="에이전트 공간"><Menu items={agentSpaces} active={active} /></NavSection> : null}
            {root === "drive" && directSpaces.length > 0 ? <NavSection label="다이렉트 메시지"><Menu items={directSpaces} active={active} /></NavSection> : null}
        </div>
    );
}
