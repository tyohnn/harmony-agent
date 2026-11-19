"use client";

import Link from "next/link";

import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@os-playground/ui/components/sidebar";
import { ArrowLeft, Bot, Folder, Hash } from "@os-playground/ui/icons";

import { deployedAgents } from "@/lib/managedAgent";
import { activeHref, type DrillRoot } from "@/lib/nav";
import { navigation, paths, type NavItem } from "@/lib/paths";

import { NavPendingRows, NavSection } from "./NavSection";

/**
 * 들어간 겹의 사이드바. Claude Console · Vercel 의 사이드바를 따른다(화면 사진): 「← 드라이브」와
 * 그 루트 메뉴의 하위 메뉴. 계정 자리는 셸이 맨 아래에 둔다.
 *
 * ⚠ 「←」는 주소를 바꾸지 않고 사이드바만 맨 위 겹으로 실행한다. 보던 화면은 그대로다.
 * ⚠ 드라이브 겹은 팀 공간 · 프로젝트 공간 · 에이전트 공간(배포된 에이전트마다, 하모니는 공간이 없어 빼고, 2026-11-19)이 메뉴 아래에 더 선다. 다이렉트 메시지 묶음은 DM 과 함께 걷었다(2026-11-17).
 * ⚠ 목록이 오기 전(`lists` 가 없을 때)에는 겹의 메뉴는 그대로 서고, 목록으로 서는 묶음 자리에 첫 묶음 하나가 막대 줄로 선다.
 */
interface Named
{
    readonly id: string;
    readonly name: string;
    /** 배포된 에이전트 목록의 하모니 줄. 「에이전트 공간」 묶음에서 뺀다 */
    readonly harmony?: boolean;
}

const TITLES: Readonly<Record<DrillRoot, string>> = { drive: "드라이브" };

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
    readonly root: DrillRoot;
    readonly pathname: string;
    readonly lists: { readonly teams: ReadonlyArray<Named>; readonly projects: ReadonlyArray<Named>; readonly deployments: ReadonlyArray<Named> } | undefined;
    /** 비우면 단추가 막힌다(목록이 오기 전) */
    readonly onBack?: () => void;
})
{
    const { teams, projects, deployments } = lists ?? { teams: NONE, projects: NONE, deployments: NONE };
    const teamSpaces: ReadonlyArray<NavItem> = teams.map((team) => ({ label: team.name, href: paths.driveSpace({ kind: "team", teamId: team.id }), icon: Folder }));
    const projectSpaces: ReadonlyArray<NavItem> = projects.map((project) => ({ label: project.name, href: paths.driveSpace({ kind: "project", projectId: project.id }), icon: Hash }));
    const agentSpaces: ReadonlyArray<NavItem> = deployedAgents(deployments).map((deployment) => ({ label: deployment.name, href: paths.driveSpace({ kind: "agent", instanceId: deployment.id }), icon: Bot }));
    const items = navigation[root];
    const active = activeHref([...items, ...teamSpaces, ...projectSpaces, ...agentSpaces], pathname);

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
            <SidebarMenu aria-label={`${TITLES[root]} 메뉴`}>
                <Menu items={items} active={active} />
            </SidebarMenu>
            {lists === undefined && root === "drive" ? <NavSection label="팀 공간"><NavPendingRows /></NavSection> : null}
            {root === "drive" && teamSpaces.length > 0 ? <NavSection label="팀 공간"><Menu items={teamSpaces} active={active} /></NavSection> : null}
            {root === "drive" && projectSpaces.length > 0 ? <NavSection label="프로젝트 공간"><Menu items={projectSpaces} active={active} /></NavSection> : null}
            {root === "drive" && agentSpaces.length > 0 ? <NavSection label="에이전트 공간"><Menu items={agentSpaces} active={active} /></NavSection> : null}
        </div>
    );
}
