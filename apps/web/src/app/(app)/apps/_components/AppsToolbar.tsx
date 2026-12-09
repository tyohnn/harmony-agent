"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { TableSearch } from "@os-playground/ui/blocks/table-search";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Check, ChevronDown, Filter, Globe, Link as LinkIcon, MoreActions, Send, ShieldCheck, Upload } from "@os-playground/ui/icons";

import { viewParamsOf, viewQuery, type ViewParams } from "@/components/customize/view";
import { paths } from "@/lib/paths";

import { AppsSearch } from "./AppsSearch";
import { CustomConnectorDialog } from "./CustomConnectorDialog";
import { PluginUploadDialog } from "./PluginUploadDialog";
import type { SearchSources } from "./searchSuggestions";

/**
 * 「앱」 화면들의 위 줄(2026-11-17, 실물 Claude 의 플러그인 화면): 검색 · 갈래 칩(전체 · 커넥터 · 스킬) · 거르기 · 「추가 ▾」(플러그인 업로드 · 커스텀 커넥터 추가)이 한 줄이다.
 * 첫 화면(`/apps`) · 「내 앱」 모두 보기(`/apps/mine`) · 스토어(`/apps?view=store`)가 같은 줄을 쓰고, 칩과 검색은 지금 주소에 `?kind=` · `?q=` 로 둔다.
 *
 * ⚠ 줄은 주소만 보고 그리고 서버의 값을 기다리지 않는다. 페이지의 기다리는 얼굴과 채운 화면이 같은 줄을 세워서,
 *    갈래를 바꾸며 본문이 읽히는 동안에도 검색칸이 사라지거나 움직이지 않는다.
 * ⚠ 검색칸은 화면이 서버에서 읽은 후보(`sources`)를 받으면 글을 칠 때 바로 아래에 드롭다운이 서고(`AppsSearch`), Enter · 「모든 결과 보기」로 `?q=` 를 건다.
 *    후보를 받지 않은 기다리는 얼굴에서는 치는 대로 `?q=` 를 바꾸는 옛 검색칸이다.
 * ⚠ 거르기 단추는 어느 목록을 볼지(모든 앱 · 내 앱 · 스토어)를 고른다. 옛 「내 항목 / 스토어」 세그먼트를 옮긴 것이다.
 */
const KINDS = [
    { kind: undefined, label: "전체" },
    { kind: "connectors", label: "커넥터" },
    { kind: "skills", label: "스킬" },
] as const;

const CHIP = "inline-flex h-[var(--control-height-sm)] items-center rounded-md px-3 text-[length:var(--ui-text-sm)] text-muted-foreground hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground";

type Place = "index" | "mine" | "store";

const placeOf = (pathname: string, params: ViewParams): Place => (pathname.startsWith("/apps/mine") ? "mine" : params.view === "store" ? "store" : "index");

const baseOf = (place: Place): string => (place === "mine" ? paths.myApps() : paths.apps());

const searchLabel = (params: ViewParams): string => KINDS.find((entry) => entry.kind === params.kind)?.label.replace("전체", "앱") ?? "앱";

function Chips({ place, params }: { readonly place: Place; readonly params: ViewParams })
{
    return (
        <nav aria-label="앱 분류" data-slot="apps-kinds" className="flex shrink-0 items-center gap-0.5 rounded-lg border p-0.5">
            {KINDS.map((entry) => (
                <Link
                    key={entry.label}
                    href={`${baseOf(place)}${viewQuery({ view: params.view, query: params.query, ...(entry.kind === undefined ? {} : { kind: entry.kind }) })}`}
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

const PLACES: ReadonlyArray<{ readonly place: Place; readonly label: string; readonly href: string }> = [
    { place: "index", label: "모든 앱", href: paths.apps() },
    { place: "mine", label: "내 앱", href: paths.myApps() },
    { place: "store", label: "스토어", href: paths.store() },
];

function PlaceFilter({ place }: { readonly place: Place })
{
    const router = useRouter();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="보기 거르기" />}><Filter aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
                {PLACES.map((entry) => (
                    <DropdownMenuItem key={entry.place} onClick={() => router.push(entry.href)}>
                        {entry.label}
                        {entry.place === place ? <Check className="ml-auto" aria-hidden /> : null}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/**
 * 「추가 ▾」(2026-11-18): 사람이 스토어 밖에서 직접 더하는 두 길뿐이다(`SELF_ADDED`). 나머지 앱은 모두 스토어에서 온다.
 * 「플러그인 만들기」 · 「Claude와 만들기」는 아직 두지 않는다.
 */
function AddMenu()
{
    const [uploading, setUploading] = useState(false);
    const [adding, setAdding] = useState(false);

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" />}>추가<ChevronDown data-icon="inline-end" aria-hidden /></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                    <DropdownMenuItem onClick={() => setUploading(true)}><Upload aria-hidden />플러그인 업로드</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setAdding(true)}><LinkIcon aria-hidden />커스텀 커넥터 추가</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <PluginUploadDialog open={uploading} onOpenChange={setUploading} />
            <CustomConnectorDialog open={adding} onOpenChange={setAdding} />
        </>
    );
}

/** 주소를 읽는 쪽: 검색 · 칩 · 거르기 */
function Bar({ params, pathname, sources }: { readonly params: ViewParams; readonly pathname: string; readonly sources: SearchSources | undefined })
{
    const router = useRouter();
    const place = placeOf(pathname, params);
    const [text, setText] = useState(params.query);
    const label = `${searchLabel(params)} 찾기`;
    const search = (query: string): void => router.replace(`${baseOf(place)}${viewQuery({ ...params, query })}`, { scroll: false });

    return (
        <>
            {sources === undefined
                ? (
                    <TableSearch
                        label={label}
                        value={text}
                        onValueChange={(next) =>
                        {
                            setText(next);
                            search(next);
                        }}
                        className="h-[var(--control-height-sm)] min-w-40 flex-1"
                    />
                )
                : <AppsSearch label={label} value={text} onValueChange={setText} onSubmit={search} sources={sources} chip={params.kind} />}
            <Chips place={place} params={params} />
            <PlaceFilter place={place} />
        </>
    );
}

function FromUrl({ sources }: { readonly sources: SearchSources | undefined })
{
    const search = useSearchParams();
    const pathname = usePathname();

    return <Bar pathname={pathname} sources={sources} params={viewParamsOf({ view: search.get("view") ?? undefined, q: search.get("q") ?? undefined, kind: search.get("kind") ?? undefined, sort: search.get("sort") ?? undefined, category: search.get("category") ?? undefined, section: search.get("section") ?? undefined })} />;
}

/**
 * `place` 는 서버가 굽는 얼굴의 자리다. 주소의 질의를 모르는 동안 그 자리의 빈 검색 · 전체 칩으로 선다.
 * `sources` 는 검색칸 드롭다운의 후보 재료다. 서버가 화면의 값과 함께 읽어 넘기고(`apps/_lib/loadAppsPage.ts`), 기다리는 얼굴은 넘기지 않는다.
 * ⚠ 「추가 ▾」는 주소를 읽지 않아 `<Suspense>` 밖에 둔다. 안에 두면 주소를 읽은 줄로 바뀔 때 다시 서서, 그사이 연 메뉴가 닫힌다.
 */
export function AppsToolbar({ place = "index", sources }: { readonly place?: Place; readonly sources?: SearchSources })
{
    return (
        <div data-slot="apps-bar" className="flex flex-wrap items-center gap-2">
            <Suspense fallback={<Bar pathname={baseOf(place)} params={viewParamsOf(place === "store" ? { view: "store" } : {})} sources={sources} />}><FromUrl sources={sources} /></Suspense>
            <AddMenu />
        </div>
    );
}

/**
 * 「앱」 · 「내 앱」 제목 오른쪽의 `···`(2026-11-17, 실물 Claude 의 플러그인 화면): 「제출」(개발자 콘솔의 제출 목록) · 「스토어」 · 「기본 앱」(2026-12-09, 옛 사용자 지정).
 * 심사자에게만 구분선 아래 「심사」(스킬과 마켓플레이스의 에이전트, 2026-11-23)가 더 선다. 연결은 앱마다의 상세와 줄의 `···` 에서 다룬다.
 */
export function AppsMenu({ reviewer = false }: { readonly reviewer?: boolean })
{
    const router = useRouter();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="앱 메뉴" />}><MoreActions aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuItem onClick={() => window.location.assign(paths.consoleSubmissions())}><Send aria-hidden />제출</DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push(paths.store())}><Globe aria-hidden />스토어</DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push(paths.linkDefaults())}><LinkIcon aria-hidden />기본 앱</DropdownMenuItem>
                {reviewer
                    ? (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => router.push(paths.skillReview())}><ShieldCheck aria-hidden />심사</DropdownMenuItem>
                        </>
                    )
                    : null}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
