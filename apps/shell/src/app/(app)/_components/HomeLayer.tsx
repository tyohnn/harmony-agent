"use client";

import Link from "next/link";

import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { Lock, Pin, Plus, Search } from "@os-playground/ui/icons";

import { type ChannelRef, type ProjectCard } from "@/lib/nav";
import { paths } from "@/lib/paths";

/**
 * 맨 위 겹. 조직의 사이드바이고 프로젝트만 카드로 선다(2026-11-17). 다이렉트 메시지 · 팀 묶음은 걷었다. 팀은 프로젝트를 찍어 내는 템플릿이 되고,
 * 하모니와의 DM 은 `/sessions` 로 그대로 열린다.
 *
 * 머리는 「프로젝트 · 수」와 찾기(⌘K 와 같은 창) · 만들기이고, 그 아래 카드가 고정한 것 → 최근에 움직인 것 차례로 선다(`projectCards`).
 * 카드는 색 타일 · 이름 · 부제(참여한 팀 또는 공개 범위) · 그 프로젝트 세션의 「답 기다림」 · 「진행 중」 수다. 맨 아래 점선 단추가 템플릿 목록으로 간다.
 *
 * ⚠ 카드의 색은 시스템의 차트 색 다섯(`--chart-1` ~ `--chart-5`) 가운데 하나다. Tailwind 가 읽도록 클래스를 글자 그대로 둔다(`TONES`).
 * ⚠ 목록이 오기 전(`cards` 가 없을 때)에는 같은 크기의 카드 두 장이 막대로 서서 값이 와도 자리가 밀리지 않는다.
 */
const TONES = [
    "bg-[color-mix(in_srgb,var(--chart-1)_16%,transparent)] text-[var(--chart-1)]",
    "bg-[color-mix(in_srgb,var(--chart-2)_16%,transparent)] text-[var(--chart-2)]",
    "bg-[color-mix(in_srgb,var(--chart-3)_16%,transparent)] text-[var(--chart-3)]",
    "bg-[color-mix(in_srgb,var(--chart-4)_16%,transparent)] text-[var(--chart-4)]",
    "bg-[color-mix(in_srgb,var(--chart-5)_16%,transparent)] text-[var(--chart-5)]",
] as const;

const CARD = "block rounded-[var(--card-radius)] border border-sidebar-border bg-card p-3 text-sidebar-foreground outline-offset-2 transition-colors hover:bg-popover";

function Counts({ card }: { readonly card: ProjectCard })
{
    if (card.waiting === 0 && card.running === 0)
    {
        return <span>{card.sessions === 0 ? "아직 세션이 없어요" : `세션 ${card.sessions}개`}</span>;
    }

    return (
        <>
        {card.waiting === 0 ? null : <span className="flex items-center gap-1.5 text-[var(--chart-3)]"><span aria-hidden className="size-1.5 rounded-full bg-current" />답 기다림 {card.waiting}</span>}
        {card.running === 0 ? null : <span className="flex items-center gap-1.5 text-[var(--chart-1)]"><span aria-hidden className="size-1.5 rounded-full bg-current" />진행 중 {card.running}</span>}
        </>
    );
}

function Card({ card, active }: { readonly card: ProjectCard; readonly active: boolean })
{
    return (
        <li>
            <Link
                href={paths.project(card.id)}
                aria-current={active ? "page" : undefined}
                data-active={active}
                className={`${CARD} data-[active=true]:border-input data-[active=true]:bg-popover data-[active=true]:shadow-[inset_0_1px_0_color-mix(in_srgb,var(--ring)_40%,transparent)]`}
            >
                <span className="flex items-center gap-2.5">
                    <span aria-hidden className={`flex size-8 shrink-0 items-center justify-center rounded-[10px] text-sm font-semibold ${TONES[card.tone] ?? TONES[0]}`}>{card.name.slice(0, 1)}</span>
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold tracking-[-0.01em] text-card-foreground">{card.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{card.subtitle}</span>
                    </span>
                    {card.pinned ? <Pin aria-label="고정됨" className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                    {!card.pinned && card.closed ? <Lock aria-label="비공개" className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                </span>
                <span className="mt-3 flex items-center gap-2.5 text-xs text-muted-foreground"><Counts card={card} /></span>
            </Link>
        </li>
    );
}

const PENDING_LENGTHS = [6, 4] as const;

function PendingCards()
{
    return (
        <>
            {PENDING_LENGTHS.map((length) => (
                <li key={length} aria-hidden className={`${CARD} pointer-events-none`}>
                    <span className="flex items-center gap-2.5">
                        <span data-slot="skeleton" className="cn-skeleton size-8 shrink-0 animate-pulse rounded-[10px]" />
                        <span className="min-w-0 flex-1 text-sm"><PendingText length={length} /></span>
                    </span>
                    <span className="mt-3 block text-xs"><PendingText length={5} /></span>
                </li>
            ))}
        </>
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
    return (
        <div data-slot="home-layer" className="flex flex-col gap-2.5 px-0.5 pt-1.5">
            <div className="flex h-7 items-center gap-0.5 px-1">
                <span className="flex-1 text-[length:var(--ui-text-sm)] text-muted-foreground">{cards === undefined ? "프로젝트" : `프로젝트 · ${cards.length}`}</span>
                <Button variant="ghost" size="icon-xs" aria-label="찾기" onClick={onSearch} disabled={onSearch === undefined}><Search aria-hidden /></Button>
                <Button variant="ghost" size="icon-xs" aria-label="프로젝트 만들기" onClick={onCreateProject} disabled={onCreateProject === undefined}><Plus aria-hidden /></Button>
            </div>

            <ul aria-label="프로젝트" className="flex flex-col gap-2.5">
                {cards === undefined
                    ? <PendingCards />
                    : cards.map((card) => <Card key={card.id} card={card} active={current?.kind === "project" && current.id === card.id} />)}
            </ul>
            {cards !== undefined && cards.length === 0 ? <p className="px-1 text-[length:var(--ui-text-xs)] text-muted-foreground">아직 프로젝트가 없어요.</p> : null}

            <Link
                href={paths.templates()}
                className="flex h-11 items-center justify-center gap-1.5 rounded-[var(--card-radius)] border border-dashed border-input text-[length:var(--ui-text-sm)] text-sidebar-foreground outline-offset-2 transition-colors hover:bg-card"
            >
                <Plus aria-hidden className="size-3.5" />템플릿으로 새 프로젝트
            </Link>
        </div>
    );
}
