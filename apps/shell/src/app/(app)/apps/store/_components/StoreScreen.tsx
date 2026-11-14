"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Card } from "@os-playground/ui/components/card";
import { Link as LinkIcon } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { authLabel, type StoreAppView, type StoreConnectorRow } from "@/lib/store";

import { StoreApps } from "./StoreApps";
import { StoreCardsPending } from "./StoreCardsPending";

/**
 * 스토어(7c). 사용자 지정 › 커넥터와 앱 › 앱의 「스토어」 보기가 한 종류씩 쓴다. 커넥터는 운영이 미리 등록한 공개 MCP 서버(노션 · 버셀 · 수파베이스 …)와 내가 등록한 커넥터이고,
 * 선택하면 상세에서 설치하고 연결한다. 앱 탭은 심사를 지나 게시된 앱 패키지이다.
 *
 * ⚠ 카드의 값은 서버가 읽어 넘긴다(`StoreData`, `apps/_lib/loadConnectors.ts` · `loadApps.ts`, 2026-11-12). 읽지 못했으면 `rows` 가 `undefined` 이고 한 줄로 알린다.
 */
export type StoreKind = "connectors" | "apps";

export type StoreData =
    | { readonly kind: "connectors"; readonly rows: ReadonlyArray<StoreConnectorRow> | undefined }
    | { readonly kind: "apps"; readonly rows: ReadonlyArray<StoreAppView> | undefined };

const TITLES: Readonly<Record<StoreKind, string>> = { connectors: "커넥터", apps: "앱" };

function ConnectorCard({ row }: { readonly row: StoreConnectorRow })
{
    const { connector } = row;

    return (
        <li data-connector={connector.slug}>
            <Link href={paths.connector(connector.slug)} className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
                <Card className="h-full gap-2 px-4 py-4 transition-colors hover:bg-muted/50">
                    <span className="flex items-center gap-3">
                        <LogoTile name={connector.name} src={connector.logo} />
                        <span className="flex min-w-0 flex-col">
                            <span className="font-medium">{connector.name}</span>
                            <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{connector.category ?? "기타"} · {authLabel(row.methods)}</span>
                        </span>
                        <span className="ml-auto flex shrink-0 gap-1">
                            {row.mine ? <Badge variant="outline">내 커넥터</Badge> : null}
                            {row.installed ? <Badge variant="secondary">설치됨</Badge> : null}
                        </span>
                    </span>
                    {connector.description === undefined ? null : <span className="line-clamp-2 text-[length:var(--ui-text-sm)] text-muted-foreground">{connector.description}</span>}
                </Card>
            </Link>
        </li>
    );
}

function StoreConnectors({ rows, query }: { readonly rows: ReadonlyArray<StoreConnectorRow> | undefined; readonly query: string })
{
    if (rows === undefined)
    {
        return <ErrorText>커넥터를 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    const found = rows.filter((row) => row.connector.name.toLowerCase().includes(query.trim().toLowerCase()));

    if (found.length === 0)
    {
        return query.trim() === ""
            ? <EmptyState media={<LinkIcon className="size-6" aria-hidden />} title="아직 게시된 커넥터가 없어요" />
            : <EmptyState media={<LinkIcon className="size-6" aria-hidden />} title={`「${query.trim()}」에 맞는 커넥터가 없어요`} description="다른 이름으로 찾아보세요." />;
    }

    return (
        <ul aria-label="커넥터" data-reveal="" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {found.map((row) => <ConnectorCard key={row.connector.id} row={row} />)}
        </ul>
    );
}

/** 스토어의 한 종류(커넥터 또는 앱)가 오기 전의 화면. 같은 머리에 카드 자리가 막대로 선다 */
export function StoreScreenPending({ kind, toolbar }: { readonly kind: StoreKind; readonly toolbar?: ReactNode })
{
    return (
        <ScreenFrame title={TITLES[kind]} toolbar={toolbar}>
            <StoreCardsPending label={TITLES[kind]} />
        </ScreenFrame>
    );
}

/** 프레임 없이 스토어 한 종류의 카드만. 사용자 지정의 커넥터 탭이 공통 프레임 안에 끼운다 */
export function StoreBody({ data, query = "" }: { readonly data: StoreData; readonly query?: string })
{
    return data.kind === "connectors" ? <StoreConnectors rows={data.rows} query={query} /> : <StoreApps rows={data.rows} query={query} />;
}

/**
 * 스토어 한 종류. 옛 스토어의 탭 하나를 떼어 낸 것이라 탭 없이 커넥터 또는 앱 카드만 그린다. `query` 는 이름으로 거른다.
 */
export function StoreScreen({ data, query = "", toolbar }: { readonly data: StoreData; readonly query?: string; readonly toolbar?: ReactNode })
{
    return (
        <ScreenFrame title={TITLES[data.kind]} toolbar={toolbar}>
            <StoreBody data={data} query={query} />
        </ScreenFrame>
    );
}
