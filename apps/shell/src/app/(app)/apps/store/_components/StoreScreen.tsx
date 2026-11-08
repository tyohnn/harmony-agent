"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Card } from "@os-playground/ui/components/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";

import { LogoTile } from "@/components/apps/LogoTile";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { authLabel, StoreConnectorRow } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";

import { StoreApps } from "./StoreApps";
import { StoreCardsPending } from "./StoreCardsPending";

/**
 * 앱 › 스토어(7c). 탭은 커넥터와 앱이다. 커넥터 탭은 운영이 미리 등록한 공개 MCP 서버(노션 · 버셀 · 수파베이스 …)와 내가 등록한 커넥터이고,
 * 고르면 상세에서 설치하고 연결한다. 앱 탭은 심사를 지나 게시된 앱 묶음이다.
 *
 * ⚠ 탭은 주소의 `?tab=` 에 둔다. 딥링크가 탭까지 가리킨다.
 */
function ConnectorCard({ row }: { readonly row: StoreConnectorRow })
{
    const { connector } = row;

    return (
        <li data-connector={connector.slug}>
            <Link href={paths.storeConnector(connector.slug)} className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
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

function StoreConnectors()
{
    const [rows, setRows] = useState<ReadonlyArray<StoreConnectorRow> | undefined | null>(null);

    useEffect(() =>
    {
        void read(Schema.Array(StoreConnectorRow), paths.storeConnectorsApi()).then(setRows);
    }, []);

    if (rows === null)
    {
        return <StoreCardsPending label="커넥터" />;
    }

    if (rows === undefined)
    {
        return <ErrorText>커넥터를 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    return (
        <ul aria-label="커넥터" data-reveal="" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((row) => <ConnectorCard key={row.connector.id} row={row} />)}
        </ul>
    );
}

/** 탭을 주소에서 읽기 전의 스토어. 같은 머리와 탭에 첫 탭(커넥터)의 칸이 막대로 선다 */
export function StoreScreenPending()
{
    return (
        <ScreenFrame title="스토어">
            <Tabs value="connectors" className="gap-4">
                <TabsList variant="line">
                    <TabsTrigger value="connectors" disabled>커넥터</TabsTrigger>
                    <TabsTrigger value="apps" disabled>앱</TabsTrigger>
                </TabsList>
                <TabsContent value="connectors"><StoreCardsPending label="커넥터" /></TabsContent>
            </Tabs>
        </ScreenFrame>
    );
}

export function StoreScreen({ searchParams }: { readonly searchParams: Promise<{ tab?: string }> })
{
    const given = use(searchParams).tab;
    const [tab, setTab] = useState(given === "apps" ? "apps" : "connectors");

    return (
        <ScreenFrame title="스토어">
            <Tabs value={tab} onValueChange={(next) =>
            {
                const picked = String(next) === "apps" ? "apps" : "connectors";

                setTab(picked);
                window.history.replaceState(null, "", paths.store(picked));
            }} className="gap-4">
                <TabsList variant="line">
                    <TabsTrigger value="connectors">커넥터</TabsTrigger>
                    <TabsTrigger value="apps">앱</TabsTrigger>
                </TabsList>
                <TabsContent value="connectors"><StoreConnectors /></TabsContent>
                <TabsContent value="apps"><StoreApps /></TabsContent>
            </Tabs>
        </ScreenFrame>
    );
}
