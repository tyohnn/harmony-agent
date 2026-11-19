"use client";

import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Card } from "@os-playground/ui/components/card";
import { Check, LayoutGrid, Plus } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { logoSrc, type StoreAppView } from "@/lib/store";

/**
 * 스토어의 앱 탭(7c-4). 심사를 지나 게시된 앱 패키지이다. 카드는 두 열이고, 오른쪽 위의 상태가 설치했으면 ✓(「설치됨」), 아니면 회색 `+`, 새 버전이 있으면 「업데이트」다.
 *
 * ⚠ 목록은 서버가 읽어 넘긴다(`apps/_lib/loadApps.ts`, 2026-11-12). 읽지 못했으면 `undefined` 이고 한 줄로 알린다.
 */
export function StoreApps({ rows, query = "" }: { readonly rows: ReadonlyArray<StoreAppView> | undefined; readonly query?: string })
{
    if (rows === undefined)
    {
        return <ErrorText>앱을 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    if (rows.length === 0)
    {
        return <EmptyState media={<LayoutGrid className="size-6" aria-hidden />} title="아직 게시된 앱이 없어요" />;
    }

    return (
        <ul aria-label="앱" data-reveal="" className="grid gap-3 sm:grid-cols-2">
            {rows.filter((row) => row.read.displayName.toLowerCase().includes(query.trim().toLowerCase())).map((row) => (
                <li key={row.listing.id} data-store-app={row.listing.slug}>
                    <Link href={paths.app(row.listing.slug)} className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
                        <Card className="h-full gap-2 px-4 py-4 transition-colors hover:bg-muted/50">
                            <span className="flex items-center gap-3">
                                <LogoTile name={row.read.displayName} src={logoSrc(row.logo)} />
                                <span className="flex min-w-0 flex-col">
                                    <span className="font-medium">{row.read.displayName}</span>
                                    <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{row.publisherName} · 설치 {row.installs}곳</span>
                                </span>
                                <span className="ml-auto flex shrink-0 self-start text-muted-foreground">
                                    {row.installed === undefined
                                        ? <Plus className="size-4" aria-label="설치 전" />
                                        : row.installed.outdated
                                            ? <span className="text-[length:var(--ui-text-xs)] text-foreground">업데이트</span>
                                            : <Check className="size-4" aria-label="설치됨" />}
                                </span>
                            </span>
                            {row.read.description === undefined ? null : <span className="line-clamp-2 text-[length:var(--ui-text-sm)] text-muted-foreground">{row.read.description}</span>}
                        </Card>
                    </Link>
                </li>
            ))}
        </ul>
    );
}
