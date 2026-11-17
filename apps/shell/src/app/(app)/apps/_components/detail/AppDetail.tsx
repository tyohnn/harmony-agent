"use client";

import type { ReactNode } from "react";

import { PendingText } from "@os-playground/blocks/pending";
import { Tooltip, TooltipContent, TooltipTrigger } from "@os-playground/ui/components/tooltip";
import { CircleCheck, ExternalLink, Info } from "@os-playground/ui/icons";

import { LogoTilePending } from "@/components/apps/LogoTile";
import { PendingFlatRows, PendingLines } from "@/components/screen/Pending";

/**
 * 앱 상세(`/apps/<번호>`, 2026-11-17, 실물 Claude 의 플러그인 상세)의 탭 본문이 함께 쓰는 조각. 머리와 탭 줄은 레이아웃이 그린다(`apps/[id]/_components/AppHeader`).
 *
 * - 개요: 설명, 그 밑 두 칸. 본문 칸은 「커넥터」 다음 「스킬」이고(`DetailSections`), 오른쪽 칸은 회색 이름표와 값(`MetaList`)이다. 맨 밑에 「관련 앱」이 설 수 있다.
 */

/** 개요의 두 칸. 좁은 화면에서는 오른쪽 칸이 본문 밑으로 내려간다 */
export function OverviewColumns({ main, aside }: { readonly main: ReactNode; readonly aside: ReactNode })
{
    return (
        <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_13rem]">
            <div className="flex min-w-0 flex-col gap-8">{main}</div>
            {aside}
        </div>
    );
}

/** 상세의 한 단락. 머리(제목과 오른쪽 단추)와 몸이다. 본문 칸의 「커넥터」 · 「스킬」, 「관련 앱」이 쓴다 */
export function DetailSection({ title, count, action, children }: { readonly title: string; readonly count?: number; readonly action?: ReactNode; readonly children: ReactNode })
{
    return (
        <section aria-label={title} className="flex flex-col gap-3">
            <div className="flex min-h-8 items-center justify-between gap-2">
                <h2 className="font-medium">{title}{count === undefined || count === 0 ? null : <span className="ml-1.5 text-muted-foreground">{count}</span>}</h2>
                {action}
            </div>
            {children}
        </section>
    );
}

export interface MetaEntry
{
    readonly label: string;
    readonly value: ReactNode;
}

/** 오른쪽 칸: 회색 이름표와 값. 값이 없는 칸(`undefined`)은 세우지 않는다 */
export function MetaList({ entries }: { readonly entries: ReadonlyArray<MetaEntry | undefined> })
{
    return (
        <aside aria-label="정보" className="self-start">
            <dl className="flex flex-col gap-4 text-[length:var(--ui-text-sm)]">
                {entries.filter((entry): entry is MetaEntry => entry !== undefined).map((entry) => (
                    <div key={entry.label} className="flex flex-col gap-1">
                        <dt className="text-muted-foreground">{entry.label}</dt>
                        <dd className="break-words">{entry.value}</dd>
                    </div>
                ))}
            </dl>
        </aside>
    );
}

/** 값이 있으면 이름표와 값의 칸, 없으면 `undefined`(세우지 않는다) */
/**
 * 오른쪽 칸 「개발사」의 값(2026-11-17, 실물 Claude 의 Developer). 이름 밑에 운영이 확인한 개발사면 파란 「확인됨」 배지와 설명 단추가 선다.
 * 확인한 개발사는 기본 제공 커넥터 · 심사를 지나 스토어에 게시된 앱이다. 머리의 확인 표시와 같은 규칙이다.
 */
export function DeveloperValue({ name, verified }: { readonly name: string; readonly verified: boolean })
{
    return (
        <span className="flex flex-col items-start gap-1.5">
            <span>{name}</span>
            {verified
                ? (
                    <span className="flex items-center gap-1.5">
                        <span data-slot="verified" className="inline-flex items-center gap-1 rounded-md bg-info-soft px-1.5 py-0.5 text-[length:var(--ui-text-xs)] font-medium text-info">
                            <CircleCheck className="size-3.5" aria-hidden />
                            확인됨
                        </span>
                        <Tooltip>
                            <TooltipTrigger render={<span role="img" aria-label="확인된 개발사란" className="inline-flex text-muted-foreground" />}><Info className="size-3.5" aria-hidden /></TooltipTrigger>
                            <TooltipContent>운영이 확인한 개발사예요. 기본 제공 커넥터와 심사를 지나 게시된 앱에 붙어요.</TooltipContent>
                        </Tooltip>
                    </span>
                )
                : null}
        </span>
    );
}

/** 오른쪽 칸 「분류」의 값. 분류마다 회색 칩이다(실물 Claude 의 Categories) */
export function CategoryChips({ items }: { readonly items: ReadonlyArray<string> })
{
    return (
        <span className="flex flex-wrap gap-1.5">
            {items.map((item) => <span key={item} data-slot="category" className="rounded-md bg-chip px-2 py-0.5">{item}</span>)}
        </span>
    );
}

/** 오른쪽 칸 「더 알아보기」의 값. 바깥으로 가는 밑줄 링크를 한 줄에 하나씩 둔다 */
export function MoreLinks({ links }: { readonly links: ReadonlyArray<{ readonly label: string; readonly href: string | undefined }> })
{
    const shown = links.filter((link): link is { readonly label: string; readonly href: string } => link.href !== undefined && link.href !== "");

    return shown.length === 0
        ? undefined
        : (
            <span className="flex flex-col items-start gap-1.5">
                {shown.map((link) => (
                    <a key={link.label} href={link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-link underline underline-offset-4">
                        {link.label}
                        <ExternalLink className="size-3.5" aria-hidden />
                    </a>
                ))}
            </span>
        );
}

/** 오른쪽 칸 「안전과 접근」의 값. 데이터가 나가는 호스트를 문장으로 말한다 */
export const safetyLine = (host: string | undefined): string => (host === undefined || host === "" ? "밖으로 데이터를 보내지 않아요." : `${host}에 데이터를 보낼 수 있어요.`);

export const meta = (label: string, value: ReactNode | undefined): MetaEntry | undefined => (value === undefined || value === "" ? undefined : { label, value });

/** 개요가 오기 전의 얼굴. 같은 설명 · 두 칸(커넥터 카드 · 스킬 줄 · 오른쪽 칸)이 서고 값 자리만 막대다 */
export function OverviewPending()
{
    return (
        <div aria-busy className="flex flex-col gap-8">
            <PendingLines className="text-[length:var(--ui-text-base)]" />
            <OverviewColumns
                main={(
                    <>
                        <DetailSection title="커넥터"><div className="rounded-xl border px-4 py-3"><span className="flex items-center gap-3"><LogoTilePending /><PendingText length={8} /></span></div></DetailSection>
                        <DetailSection title="스킬"><ul className="flex flex-col"><PendingFlatRows /></ul></DetailSection>
                    </>
                )}
                aside={<MetaList entries={[{ label: "개발사", value: <PendingText length={6} /> }, { label: "안전과 접근", value: <PendingText length={10} /> }]} />}
            />
        </div>
    );
}
