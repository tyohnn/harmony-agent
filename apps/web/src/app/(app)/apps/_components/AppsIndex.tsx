"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { ArrowRight, Blocks, CircleCheck } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import type { ViewParams } from "@/components/customize/view";
import { ErrorText } from "@/components/screen/ErrorText";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { logoSrc } from "@/lib/store";
import { useViewer } from "@/lib/useViewer";

import type { AppsData } from "../_lib/loadAppsPage";

import { AppsMenu, AppsToolbar } from "./AppsToolbar";
import { MyAppList } from "./MyAppRows";
import { filterRows, INDEX_ROWS, myAppRows, overflowLine, sourceHintsOf } from "./myApps";
import { searchSourcesOf } from "./searchSuggestions";
import { popularEntries, storeEntries, type StoreEntry } from "./storeEntries";

/**
 * 「앱」의 첫 화면(2026-11-17, 실물 Claude 의 플러그인 첫 화면). 위 줄(검색 · 칩 · 거르기 · 추가) 밑에 「내 앱」(앞의 넷과 넘친 것의 회색 한 줄)과
 * 「많이 쓰는 앱」(스토어의 두 칸 격자)이 서고, 둘 다 「모두 보기 →」로 내 앱 모두 보기 · 스토어에 간다. 칩과 검색은 두 묶음을 함께 거른다.
 *
 * ⚠ 심사 대기와 「내 연결」은 모두 보기(`/apps/mine`)에 선다. 첫 화면은 고르는 화면이라 줄만 둔다.
 */
type Index = Extract<AppsData, { readonly kind: "index" }>;

export function AppsSection({ title, more, children }: { readonly title: string; readonly more?: { readonly href: string; readonly label?: string; readonly name?: string }; readonly children: ReactNode })
{
    return (
        <section aria-label={title} className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
                <h2 className="font-medium">{title}</h2>
                {more === undefined ? null : <Link href={more.href} aria-label={more.name} className="flex items-center gap-1 text-[length:var(--ui-text-sm)] text-muted-foreground hover:text-foreground">{more.label ?? "모두 보기"}<ArrowRight className="size-4" aria-hidden /></Link>}
            </div>
            {children}
        </section>
    );
}

function EntryCard({ entry }: { readonly entry: StoreEntry })
{
    return (
        <li data-store-entry={entry.key} className="relative after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-12 after:h-px after:bg-border after:content-[''] last:after:hidden hover:after:hidden sm:[&:nth-last-child(2):nth-child(odd)]:after:hidden">
            <Link href={entry.href} className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-3 hover:bg-muted/40">
                <LogoTile name={entry.name} src={entry.logo} />
                <span className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-1.5"><span className="truncate font-medium">{entry.name}</span><CircleCheck role="img" aria-label="확인된 앱" className="size-3.5 shrink-0 text-muted-foreground" /></span>
                    {entry.description === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{entry.description}</span>}
                    <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{entry.line}</span>
                </span>
            </Link>
        </li>
    );
}

/** 「많이 쓰는 앱」의 두 칸 격자. 스토어 상세에도 「관련 앱」으로 같은 격자가 선다 */
export function EntryGrid({ label, entries }: { readonly label: string; readonly entries: ReadonlyArray<StoreEntry> })
{
    return <ul aria-label={label} className="grid gap-x-8 sm:grid-cols-2">{entries.map((entry) => <EntryCard key={entry.key} entry={entry} />)}</ul>;
}

function MyApps({ data, params }: { readonly data: Index; readonly params: ViewParams })
{
    const viewer = useViewer();

    if (data.apps === undefined)
    {
        return <ErrorText>앱 목록을 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    const { hints, myConnectors } = sourceHintsOf(data.storeApps, data.storeConnectors, viewer);
    const rows = filterRows(myAppRows(data.apps, data.orgApps ?? [], hints, myConnectors), params.kind, params.query);
    const overflow = overflowLine(rows.slice(INDEX_ROWS).map((row) => row.name));

    if (rows.length === 0)
    {
        return <EmptyState media={<Blocks className="size-6" aria-hidden />} title={params.query.trim() === "" ? "아직 설치한 앱이 없어요" : `「${params.query.trim()}」에 맞는 앱이 없어요`} />;
    }

    return (
        <MyAppList
            label="내 앱"
            rows={rows.slice(0, INDEX_ROWS)}
            footer={overflow === undefined ? null : <Link href={paths.myApps(params.kind)} className="pt-3 pl-12 text-[length:var(--ui-text-sm)] text-muted-foreground hover:text-foreground">{overflow}</Link>}
        />
    );
}

function Popular({ data, params }: { readonly data: Index; readonly params: ViewParams })
{
    if (data.storeApps === undefined && data.storeConnectors === undefined)
    {
        return <ErrorText>스토어를 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    const entries = popularEntries(storeEntries({ apps: data.storeApps ?? [], connectors: data.storeConnectors ?? [], logoOf: (row) => logoSrc(row.logo), hrefOf: paths.app }), params.kind, params.query);

    return entries.length === 0
        ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">더 설치할 앱이 없어요.</p>
        : <EntryGrid label="많이 쓰는 앱" entries={entries} />;
}

export function AppsIndex({ data, params }: { readonly data: Index; readonly params: ViewParams })
{
    return (
        <ScreenFrame title="앱" actions={<AppsMenu reviewer={data.reviewer} />} toolbar={<AppsToolbar sources={searchSourcesOf(data)} />} width="content" sticky>
            <div className="flex flex-col gap-10">
                <AppsSection title="내 앱" more={{ href: paths.myApps(params.kind), name: "내 앱 모두 보기" }}><MyApps data={data} params={params} /></AppsSection>
                {data.orgApps === undefined ? <ErrorText size="sm">조직 앱을 읽지 못했어요. 새로고침해 주세요.</ErrorText> : null}
                <AppsSection title="많이 쓰는 앱" more={{ href: `${paths.store(params.kind)}`, name: "많이 쓰는 앱 모두 보기" }}><Popular data={data} params={params} /></AppsSection>
            </div>
        </ScreenFrame>
    );
}
