"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { PendingText } from "@os-playground/blocks/pending";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { ArrowLeft } from "@os-playground/ui/icons";

import { LogoTilePending } from "@/components/apps/LogoTile";
import { PendingFlatRows, PendingLines } from "@/components/screen/Pending";
import { ScreenBody } from "@/components/screen/ScreenFrame";

/**
 * 앱 상세의 한 모양(2026-11-17, 실물 Claude 의 플러그인 상세). 스토어 앱(`/apps/[slug]`) · 조직 앱(`/apps/org/[id]`) · 커넥터(`/apps/connectors/[slug]`) ·
 * 스토어의 독립 스킬(`/apps/skills/store/[id]`)이 함께 쓴다.
 *
 * - 머리: 「← 앱」, 로고 · 이름 · 회색 「만든 곳 · 한 줄 설명」, 오른쪽에 `···` 와 주된 단추 하나(설치 · 추가 · 다른 계정 연결하기).
 * - 탭: 개요 · 권한 · 파일. 권한 · 파일은 그 앱에 있을 때만 서고, 개요 하나뿐이면 탭 줄을 세우지 않는다. 처음 탭은 주소의 `?tab=permissions|files` 다.
 * - 개요: 설명, 그 밑 두 칸. 본문 칸은 「커넥터」 다음 「스킬」이고(`DetailSections`), 오른쪽 칸은 회색 이름표와 값(`MetaList`)이다. 맨 밑에 「관련 앱」이 설 수 있다.
 *
 * ⚠ 본문 칸의 폭은 앱 화면들과 같은 가운데 기둥이다(`ScreenBody` 의 `content`).
 */
export interface DetailBack
{
    readonly label: string;
    readonly href: string;
}

export type DetailTab = "overview" | "permissions" | "files";

const TAB_LABELS: Readonly<Record<DetailTab, string>> = { overview: "개요", permissions: "권한", files: "파일" };

function BackLink({ back }: { readonly back: DetailBack })
{
    return <Link href={back.href} className="flex w-fit items-center gap-2 text-[length:var(--ui-text-sm)] hover:underline"><ArrowLeft className="size-4" aria-hidden />{back.label}</Link>;
}

function Header({ logo, name, subtitle, badges, actions }: { readonly logo: ReactNode; readonly name: string; readonly subtitle: string; readonly badges?: ReactNode; readonly actions?: ReactNode })
{
    return (
        <header data-slot="app-detail-header" className="flex flex-wrap items-center gap-x-4 gap-y-3">
            {logo}
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <h1 className="flex flex-wrap items-center gap-2 text-[length:var(--heading-font-size-lg)] leading-[var(--heading-line-height-lg)]">{name}{badges}</h1>
                {subtitle === "" ? null : <p className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{subtitle}</p>}
            </div>
            {actions === undefined ? null : <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
    );
}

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

const tabOf = (value: string | null, tabs: ReadonlyArray<DetailTab>): DetailTab => (value !== null && (tabs as ReadonlyArray<string>).includes(value) ? (value as DetailTab) : "overview");

function DetailTabs({ panels }: { readonly panels: Readonly<Partial<Record<DetailTab, ReactNode>>> })
{
    const tabs = (["overview", "permissions", "files"] as const).filter((tab) => panels[tab] !== undefined);
    const search = useSearchParams();
    const [tab, setTab] = useState<DetailTab>(tabOf(search.get("tab"), tabs));

    if (tabs.length === 1)
    {
        return <div className="flex flex-col gap-8">{panels.overview}</div>;
    }

    return (
        <Tabs value={tab} onValueChange={(next) => setTab(tabOf(String(next), tabs))}>
            <TabsList variant="line">
                {tabs.map((value) => <TabsTrigger key={value} value={value}>{TAB_LABELS[value]}</TabsTrigger>)}
            </TabsList>
            {tabs.map((value) => <TabsContent key={value} value={value}><div className="flex flex-col gap-8 pt-6">{panels[value]}</div></TabsContent>)}
        </Tabs>
    );
}

export function AppDetailFrame({ back, logo, name, subtitle, badges, actions, notice, overview, permissions, files, children }: {
    readonly back: DetailBack;
    readonly logo: ReactNode;
    readonly name: string;
    readonly subtitle: string;
    readonly badges?: ReactNode;
    /** 머리 오른쪽: `···` 와 주된 단추 하나 */
    readonly actions?: ReactNode;
    /** 머리 밑의 한 줄(오류 · 안내) */
    readonly notice?: ReactNode;
    readonly overview: ReactNode;
    readonly permissions?: ReactNode;
    readonly files?: ReactNode;
    /** 창(대화 상자) 자리 */
    readonly children?: ReactNode;
})
{
    return (
        <ScreenBody width="content">
            <BackLink back={back} />
            <Header logo={logo} name={name} subtitle={subtitle} badges={badges} actions={actions} />
            {notice}
            <DetailTabs panels={{ overview, ...(permissions === undefined ? {} : { permissions }), ...(files === undefined ? {} : { files }) }} />
            {children}
        </ScreenBody>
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

/**
 * 상세가 오기 전의 얼굴. 같은 「← 앱」 · 머리(로고 · 이름 · 회색 글) · 설명 · 두 칸(커넥터 카드 · 스킬 줄 · 오른쪽 칸)이 서고 값 자리만 막대다.
 * 네 상세의 라우트가 fallback 으로 함께 쓴다.
 */
export function AppDetailPending({ back }: { readonly back: DetailBack })
{
    return (
        <div aria-busy className="flex h-full min-h-0 flex-col">
            <ScreenBody width="content">
                <BackLink back={back} />
                <header aria-hidden data-slot="app-detail-header" className="flex flex-wrap items-center gap-x-4 gap-y-3">
                    <LogoTilePending />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <h1 className="text-[length:var(--heading-font-size-lg)] leading-[var(--heading-line-height-lg)]"><PendingText length={8} /></h1>
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground"><PendingText length={18} /></p>
                    </div>
                </header>
                <div aria-hidden className="flex flex-col gap-8">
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
            </ScreenBody>
        </div>
    );
}
