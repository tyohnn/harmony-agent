"use client";

import Link from "next/link";

import { SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "@os-playground/ui/components/sidebar";
import { Plus, Search } from "@os-playground/ui/icons";

import { type ChannelRef, type ProjectCard } from "@/lib/nav";
import { paths } from "@/lib/paths";

import { NavPendingRows, NavSection } from "./NavSection";

/**
 * 맨 위 겹. 클로드 앱의 사이드바를 따라 줄로만 선다(2026-12-07, 화면 사진): 위에 할 일 줄(「프로젝트 만들기」 · 찾기),
 * 아래에 프로젝트가 「고정됨」 → 「프로젝트」 묶음으로 한 줄씩 선다. 프로젝트 카드(2026-11-17)를 줄로 줄였다. 홈 · 내 활동 · 루트 메뉴는 그대로 아이콘 줄에 있다.
 *
 * ⚠ 고정한 것은 「고정됨」, 나머지는 「프로젝트」 묶음에 선다. 묶음 안의 차례는 `projectCards` 가 정한다(최근에 움직인 것부터).
 *    새 프로젝트는 고정하지 않은 채로 서고(커널의 `projects.ts`), 사람이 프로젝트 화면 ⋯ 의 「고정하기」로 올린다. 기본 프로젝트는 고정한 채로 선다.
 * ⚠ 「고정됨」은 고정한 것이 없으면 서지 않는다. 「프로젝트」 묶음은 비어도 서고 안내 한 줄을 둔다. 새 프로젝트가 그 목록에 들어오는 자리다.
 * ⚠ 프로젝트 줄의 수는 답을 기다리는 세션의 수 하나다. 없으면 서지 않고, 숫자만 보이므로 툴팁에 「답 기다림 N」을 둔다. 공개 범위는 줄에 달지 않는다.
 * ⚠ 줄 타일의 색은 시스템의 차트 색 다섯(`--chart-1` ~ `--chart-5`) 가운데 하나다. Tailwind 가 읽도록 클래스를 글자 그대로 둔다(`TONES`).
 * ⚠ 목록이 오기 전(`cards` 가 없을 때)에는 할 일 줄은 그대로 서고 프로젝트 자리에 막대 줄이 선다. 만들기 · 찾기는 받을 곳이 없어 막힌다.
 */
const TONES = [
    "bg-[color-mix(in_srgb,var(--chart-1)_16%,transparent)] text-[var(--chart-1)]",
    "bg-[color-mix(in_srgb,var(--chart-2)_16%,transparent)] text-[var(--chart-2)]",
    "bg-[color-mix(in_srgb,var(--chart-3)_16%,transparent)] text-[var(--chart-3)]",
    "bg-[color-mix(in_srgb,var(--chart-4)_16%,transparent)] text-[var(--chart-4)]",
    "bg-[color-mix(in_srgb,var(--chart-5)_16%,transparent)] text-[var(--chart-5)]",
] as const;

function ProjectRow({ card, active }: { readonly card: ProjectCard; readonly active: boolean })
{
    return (
        <SidebarMenuItem>
            <SidebarMenuButton render={<Link href={paths.project(card.id)} aria-current={active ? "page" : undefined} />} isActive={active}>
                <span aria-hidden className={`flex size-4 shrink-0 items-center justify-center rounded-[5px] text-[10px] font-semibold ${TONES[card.tone] ?? TONES[0]}`}>{card.name.slice(0, 1)}</span>
                <span className="truncate">{card.name}</span>
            </SidebarMenuButton>
            {card.waiting === 0 ? null : <SidebarMenuBadge aria-label={`답 기다림 ${card.waiting}`} title={`답 기다림 ${card.waiting}`} className="text-[var(--chart-3)]">{card.waiting}</SidebarMenuBadge>}
        </SidebarMenuItem>
    );
}

export function HomeLayer({ current, cards, onSearch, onCreateProject }: {
    readonly current: ChannelRef | undefined;
    readonly cards: ReadonlyArray<ProjectCard> | undefined;
    /** 비우면 단추가 막힌다(목록이 오기 전) */
    readonly onSearch?: () => void;
    readonly onCreateProject?: () => void;
})
{
    const isActive = (card: ProjectCard): boolean => current?.kind === "project" && current.id === card.id;
    const pinned = (cards ?? []).filter((card) => card.pinned);
    const rest = (cards ?? []).filter((card) => !card.pinned);

    return (
        <div data-slot="home-layer" className="flex flex-col">
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton onClick={onCreateProject} disabled={onCreateProject === undefined}>
                        <Plus aria-hidden />
                        <span>프로젝트 만들기</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                    <SidebarMenuButton onClick={onSearch} disabled={onSearch === undefined}>
                        <Search aria-hidden />
                        <span className="flex-1">찾기</span>
                        <kbd aria-hidden className="text-[length:var(--ui-text-xs)] text-muted-foreground">⌘K</kbd>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>

            {pinned.length === 0 ? null : <NavSection label="고정됨">{pinned.map((card) => <ProjectRow key={card.id} card={card} active={isActive(card)} />)}</NavSection>}
            <NavSection label="프로젝트">
                {cards === undefined
                    ? <NavPendingRows />
                    : rest.map((card) => <ProjectRow key={card.id} card={card} active={isActive(card)} />)}
                {cards !== undefined && rest.length === 0
                    ? <SidebarMenuItem className="px-2 py-1 text-[length:var(--ui-text-xs)] text-muted-foreground">{cards.length === 0 ? "아직 프로젝트가 없어요." : "고정하지 않은 프로젝트가 없어요."}</SidebarMenuItem>
                    : null}
            </NavSection>
        </div>
    );
}
