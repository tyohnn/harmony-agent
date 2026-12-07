"use client";

import Link from "next/link";

import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@os-playground/ui/components/sidebar";
import { ArrowLeft, Bot, Hash } from "@os-playground/ui/icons";

import { activeHref, driveSections, type DrillRoot } from "@/lib/nav";
import { navigation, paths, type NavItem } from "@/lib/paths";

import { NavPendingRows, NavSection } from "./NavSection";

/**
 * 들어간 겹의 사이드바. Claude Console · Vercel 의 사이드바를 따른다(화면 사진): 「← 드라이브」와
 * 그 루트 메뉴의 하위 메뉴. 계정 자리는 셸이 맨 아래에 둔다.
 *
 * ⚠ 「←」는 주소를 바꾸지 않고 사이드바만 맨 위 겹으로 실행한다. 보던 화면은 그대로다.
 * ⚠ 드라이브 겹은 프로젝트 공간 · 에이전트 공간(고용한 에이전트마다, 하모니는 공간이 없어 빼고, 2026-11-19)이 메뉴 아래에 더 선다(`driveSections`).
 *    다이렉트 메시지 묶음은 DM 과 함께(2026-11-17), 팀 공간은 팀과 함께(2026-11-20) 걷었다.
 * ⚠ 목록이 오기 전(`lists` 가 없을 때)에는 겹의 메뉴는 그대로 서고, 목록으로 서는 묶음 자리에 첫 묶음 하나가 막대 줄로 선다.
 */
interface Named
{
    readonly id: string;
    readonly name: string;
    /** 고용한 에이전트 목록의 하모니 줄. 「에이전트 공간」 묶음에서 뺀다 */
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
    readonly lists: { readonly projects: ReadonlyArray<Named>; readonly deployments: ReadonlyArray<Named> } | undefined;
    /** 비우면 단추가 막힌다(목록이 오기 전) */
    readonly onBack?: () => void;
})
{
    const { projects, deployments } = lists ?? { projects: NONE, deployments: NONE };
    const sections = driveSections({ projects, deployments }).map((section) => ({
        label: section.label,
        items: section.spaces.map((space): NavItem => ({ label: space.label, href: space.href, icon: section.kind === "project" ? Hash : Bot })),
    }));
    const items = navigation[root];
    const active = activeHref([...items, ...sections.flatMap((section) => section.items)], pathname);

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
            {lists === undefined && root === "drive" ? <NavSection label="프로젝트 공간"><NavPendingRows /></NavSection> : null}
            {root === "drive" ? sections.filter((section) => section.items.length > 0).map((section) => <NavSection key={section.label} label={section.label}><Menu items={section.items} active={active} /></NavSection>) : null}
        </div>
    );
}
