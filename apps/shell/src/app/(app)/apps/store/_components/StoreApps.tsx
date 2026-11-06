"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Card } from "@os-playground/ui/components/card";
import { LayoutGrid } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { StoreAppView } from "@/lib/store";

/**
 * 스토어의 앱 탭(7c-4). 심사를 지나 게시된 앱 묶음이다. 설치했으면 「설치됨」, 새 판이 있으면 「업데이트」가 선다.
 */
export function StoreApps()
{
    const [rows, setRows] = useState<ReadonlyArray<StoreAppView> | undefined | null>(null);

    useEffect(() =>
    {
        void read(Schema.Array(StoreAppView), paths.storeAppsApi()).then(setRows);
    }, []);

    if (rows === null)
    {
        return null;
    }

    if (rows === undefined)
    {
        return <p role="alert" className="text-destructive">앱을 읽지 못했어요. 새로 고쳐 주세요.</p>;
    }

    if (rows.length === 0)
    {
        return <EmptyState media={<LayoutGrid className="size-6" aria-hidden />} title="아직 게시된 앱이 없어요" description="개발자가 올린 앱이 심사를 지나면 여기에 서요." />;
    }

    return (
        <ul aria-label="앱" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((row) => (
                <li key={row.listing.id} data-store-app={row.listing.slug}>
                    <Link href={paths.storeApp(row.listing.slug)} className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
                        <Card className="h-full gap-2 px-4 py-4 transition-colors hover:bg-muted/50">
                            <span className="flex items-center gap-3">
                                <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted font-semibold">{row.read.displayName.slice(0, 1)}</span>
                                <span className="flex min-w-0 flex-col">
                                    <span className="font-medium">{row.read.displayName}</span>
                                    <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{row.publisherName} · 설치 {row.installs}곳</span>
                                </span>
                                <span className="ml-auto flex shrink-0 gap-1">
                                    {row.installed === undefined ? null : row.installed.outdated ? <Badge variant="outline">업데이트</Badge> : <Badge variant="secondary">설치됨</Badge>}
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
