"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { AppsBar } from "@/components/apps/AppsTabs";
import { ViewSwitch } from "@/components/customize/ViewSwitch";
import { viewParamsOf, viewQuery, type ViewParams } from "@/components/customize/view";
import { paths } from "@/lib/paths";

/**
 * 「앱」 화면의 위 줄(2026-11-16): 탭(앱 · 기본 앱 · 개발자 콘솔) · 「내 항목 / 스토어」 · 검색, 스토어면 그 아래 갈래 칩(앱 · 커넥터 · 스킬).
 *
 * ⚠ 줄은 주소(`?view=` · `?kind=` · `?q=`)만 보고 그리고 서버의 값을 기다리지 않는다. 페이지의 기다리는 얼굴과 채운 화면이 같은 줄을 세워서,
 *    갈래를 바꾸며 본문이 읽히는 동안에도 검색칸이 사라지거나 움직이지 않는다(옛 사용자 지정의 공통 프레임과 같은 까닭이다).
 * ⚠ 서버가 굽는 얼굴에는 주소의 질의를 모르므로 「내 항목」 · 빈 검색의 줄이 선다.
 */
const KINDS = [
    { kind: undefined, label: "앱" },
    { kind: "connectors", label: "커넥터" },
    { kind: "skills", label: "스킬" },
] as const;

const CHIP = "inline-flex h-[var(--control-height-sm)] items-center rounded-full border border-border px-3 text-[length:var(--ui-text-sm)] text-muted-foreground hover:text-foreground aria-[current=page]:border-transparent aria-[current=page]:bg-foreground aria-[current=page]:text-background";

function StoreChips({ params }: { readonly params: ViewParams })
{
    return (
        <nav aria-label="스토어 갈래" data-slot="store-kinds" className="flex flex-wrap items-center gap-2">
            {KINDS.map((entry) => (
                <Link
                    key={entry.label}
                    href={`${paths.apps()}${viewQuery({ view: "store", query: params.query, ...(entry.kind === undefined ? {} : { kind: entry.kind }) })}`}
                    aria-current={params.kind === entry.kind ? "page" : undefined}
                    className={CHIP}
                    scroll={false}
                >
                    {entry.label}
                </Link>
            ))}
        </nav>
    );
}

const searchLabel = (params: ViewParams): string => (params.view === "mine" ? "앱" : KINDS.find((entry) => entry.kind === params.kind)?.label ?? "앱");

function Bar({ params }: { readonly params: ViewParams })
{
    return (
        <div className="flex flex-col gap-3">
            <AppsBar>
                <div data-slot="apps-bar" className="flex min-w-0 flex-1 flex-wrap items-center gap-2"><ViewSwitch inBar params={params} label={searchLabel(params)} /></div>
            </AppsBar>
            {params.view === "store" ? <StoreChips params={params} /> : null}
        </div>
    );
}

function FromUrl()
{
    const search = useSearchParams();

    return <Bar params={viewParamsOf({ view: search.get("view") ?? undefined, q: search.get("q") ?? undefined, kind: search.get("kind") ?? undefined, sort: search.get("sort") ?? undefined, category: search.get("category") ?? undefined, section: search.get("section") ?? undefined })} />;
}

export function AppsToolbar()
{
    return <Suspense fallback={<Bar params={viewParamsOf({})} />}><FromUrl /></Suspense>;
}
