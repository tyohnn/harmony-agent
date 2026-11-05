"use client";

import Link from "next/link";

import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@os-playground/ui/components/sidebar";
import { ArrowLeft, Folder, Hash, Settings } from "@os-playground/ui/icons";

import { activeHref, type Root } from "@/lib/nav";
import { navigation, paths, type NavItem } from "@/lib/paths";

import { NavSection } from "./NavSection";

/**
 * 들어간 겹의 사이드바. Claude Console · Vercel 의 사이드바를 따른다(화면 사진): 「← 에이전트」, 작업 공간 고르기(「Default」),
 * 그 루트 메뉴의 하위 메뉴. 계정 자리는 셸이 맨 아래에 둔다.
 *
 * ⚠ 「←」는 주소를 바꾸지 않고 사이드바만 맨 위 겹으로 돌린다. 보던 화면은 그대로다.
 * ⚠ 작업 공간은 지금 하나(「Default」)다. 조직에 작업 공간이 여럿이 되면 이 칸이 고른다.
 * ⚠ 팀 겹은 팀마다 팀 설정이, 드라이브 겹은 팀 공간과 프로젝트 공간이 메뉴 아래에 더 선다.
 */
interface Named
{
    readonly id: string;
    readonly name: string;
}

const TITLES: Readonly<Record<Root, string>> = { agents: "에이전트", teams: "팀", apps: "앱", drive: "드라이브" };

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

export function DrillLayer({ root, pathname, teams, projects, onBack }: {
    readonly root: Root;
    readonly pathname: string;
    readonly teams: ReadonlyArray<Named>;
    readonly projects: ReadonlyArray<Named>;
    readonly onBack: () => void;
})
{
    const teamItems: ReadonlyArray<NavItem> = teams.map((team) => ({ label: team.name, href: paths.teamSettings(team.id), icon: Settings }));
    const teamSpaces: ReadonlyArray<NavItem> = teams.map((team) => ({ label: team.name, href: paths.driveSpace({ kind: "team", teamId: team.id }), icon: Folder }));
    const projectSpaces: ReadonlyArray<NavItem> = projects.map((project) => ({ label: project.name, href: paths.driveSpace({ kind: "project", projectId: project.id }), icon: Hash }));
    const items = navigation[root];
    const active = activeHref([...items, ...teamItems, ...teamSpaces, ...projectSpaces], pathname);

    return (
        <div data-slot="drill-layer" className="flex flex-col gap-2">
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton onClick={onBack} className="font-semibold">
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
            {root === "teams" && teamItems.length > 0 ? <NavSection label="팀 설정"><Menu items={teamItems} active={active} /></NavSection> : null}
            {root === "drive" && teamSpaces.length > 0 ? <NavSection label="팀 공간"><Menu items={teamSpaces} active={active} /></NavSection> : null}
            {root === "drive" && projectSpaces.length > 0 ? <NavSection label="프로젝트 공간"><Menu items={projectSpaces} active={active} /></NavSection> : null}
        </div>
    );
}
