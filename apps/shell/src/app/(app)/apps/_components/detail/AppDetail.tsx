"use client";

import type { ReactNode } from "react";

import { PendingText } from "@os-playground/blocks/pending";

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
                aside={<MetaList entries={[{ label: "만든 곳", value: <PendingText length={6} /> }, { label: "안전과 접근", value: <PendingText length={10} /> }]} />}
            />
        </div>
    );
}
