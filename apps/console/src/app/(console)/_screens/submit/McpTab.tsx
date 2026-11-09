"use client";

import { useCallback, useEffect, useState } from "react";
import { Schema } from "effect";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { ChevronsUpDown, Download, RefreshCw, Search } from "@os-playground/ui/icons";

import { checkedLabel, connectNote, connectorFor, domainBadge, mcpJsonFile, serverFindings, toolAvailability, toolRows, toolsBadge, type Availability } from "@/lib/mcp-tab";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { DevConnectorRow, type VersionView } from "@/lib/store";

import { ConnectSheet, type ConnectBusy } from "./ConnectSheet";

/**
 * 제출 화면의 MCP 탭. ChatGPT 의 MCP 탭처럼 서버 고르기 · 서버 카드(주소 · 인증 · 키, 다시 연결 · 다시 스캔 · mcp.json 내려받기) · 도구 목록을 두고,
 * 「다시 연결」이 「MCP 서버 연결」 시트를 연다. 커넥터 등록부의 창구(목록 · 스캔 · 도메인 확인 · 등록)를 그대로 쓴다.
 *
 * ⚠ 묶음의 MCP 서버는 하나다(ChatGPT 와 같다). 서버 고르기에는 그 하나만 선다.
 * ⚠ 스캔 · 도메인 확인 · 등록이 끝나면 제출의 검사도 다시 부른다(`onChanged`). 발견한 것과 머리의 MCP 설정이 함께 바뀐다.
 */
interface McpTabProps
{
    readonly version: VersionView;
    /** 스토어의 목록이 이 판을 가리키는가와 보일 도구. 도구 표의 「게시 여부」가 읽는다 */
    readonly availability: Availability;
    readonly onChanged: () => void;
}

const Registered = Schema.Struct({ connector: Schema.Struct({ id: Schema.String }) });

const Authorization = Schema.Struct({ authorizationUrl: Schema.String });

/** 커넥터를 읽는 동안 배지가 설 자리. 같은 높이로 비워 두어 값이 와도 줄이 움직이지 않는다 */
function BadgeSlot()
{
    return <span aria-hidden className="inline-block h-5 w-16 rounded-full bg-muted" />;
}

function download(name: string, url: string): void
{
    const link = document.createElement("a");

    link.href = URL.createObjectURL(new Blob([mcpJsonFile(name, url)], { type: "application/json" }));
    link.download = "mcp.json";
    link.click();
    URL.revokeObjectURL(link.href);
}

export function McpTab({ version, availability, onChanged }: McpTabProps)
{
    const [rows, setRows] = useState<ReadonlyArray<DevConnectorRow> | null>(null);
    const [sheet, setSheet] = useState(false);
    const [busy, setBusy] = useState<ConnectBusy>(null);
    const [note, setNote] = useState<string | null>(null);
    const server = version.read.server;

    const load = useCallback((): void =>
    {
        void read(Schema.Array(DevConnectorRow), paths.devConnectorsApi()).then((found) => setRows(found ?? []));
    }, []);

    useEffect(load, [load]);

    // 인가 서버에서 돌아왔으면 그 까닭을 알리고 시트를 연다. 주소의 표시는 지워 새로 고쳐도 다시 뜨지 않게 한다
    useEffect(() =>
    {
        const url = new URL(window.location.href);
        const returned = connectNote(url.searchParams.get("connector-connect"));

        if (returned !== undefined)
        {
            setNote(returned);
            setSheet(true);
            url.searchParams.delete("connector-connect");
            window.history.replaceState(null, "", `${url.pathname}${url.search}`);
        }
    }, []);

    const row = rows === null ? undefined : connectorFor(rows, version);
    const tools = toolsBadge(row?.scan);
    const domain = domainBadge(row);
    const toolList = toolRows(row?.scan);
    const findings = serverFindings(row?.scan);

    const act = (kind: Exclude<ConnectBusy, null>, run: () => Promise<{ readonly ok: boolean; readonly error?: string }>, done: string, failed: string): void =>
    {
        setBusy(kind);
        setNote(null);
        void run().then((sent) =>
        {
            setBusy(null);
            setNote(sent.ok ? done : sent.error ?? failed);
            load();
            onChanged();
        });
    };

    const scan = (): void =>
    {
        if (row !== undefined)
        {
            act("scan", () => send(Schema.Unknown, paths.devConnectorScanApi(row.connector.id), { method: "POST" }), "다시 스캔했어요.", "스캔하지 못했어요. 잠시 뒤 다시 해 주세요.");
        }
    };

    const verify = (base: string): void =>
    {
        if (row !== undefined)
        {
            act("verify", () => send(Schema.Unknown, paths.devConnectorVerifyApi(row.connector.id), json("POST", { base: base.trim() })), "도메인을 확인했어요.", "도메인을 확인하지 못했어요. 잠시 뒤 다시 해 주세요.");
        }
    };

    const connect = (): void =>
    {
        if (row === undefined)
        {
            return;
        }

        setBusy("connect");
        setNote(null);
        void send(Authorization, paths.devConnectorConnectApi(row.connector.id), json("POST", { returnTo: `${window.location.pathname}?tab=mcp` })).then((sent) =>
        {
            if (sent.ok)
            {
                window.location.assign(sent.value.authorizationUrl);

                return;
            }

            setBusy(null);
            setNote(sent.error);
        });
    };

    const disconnect = (): void =>
    {
        if (row !== undefined)
        {
            act("disconnect", () => send(Schema.Unknown, paths.devConnectorConnectApi(row.connector.id), { method: "DELETE" }), "연결을 끊었어요.", "연결을 끊지 못했어요. 잠시 뒤 다시 해 주세요.");
        }
    };

    const register = (): void =>
        act("register", () => send(Registered, paths.devConnectorsApi(), json("POST", { url: server.url, name: version.read.displayName, slug: version.read.appId })), "커넥터를 등록하고 스캔했어요.", "등록하지 못했어요. 잠시 뒤 다시 해 주세요.");

    return (
        <div className="flex flex-col gap-6 px-6 py-6">
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="w-fit min-w-48 justify-between" aria-label="MCP 서버 고르기" />}>
                    {server.name}
                    <ChevronsUpDown className="text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                    <DropdownMenuItem>{server.name}</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <section aria-label="MCP 서버" data-slot="mcp-card" className="flex flex-col rounded-xl border">
                <div className="flex flex-col gap-4 px-5 py-4">
                    <span className="flex items-center gap-3">
                        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted font-semibold">{version.read.displayName.slice(0, 1)}</span>
                        <span className="font-medium">{version.read.displayName}</span>
                    </span>
                    <dl className="grid gap-4 text-[length:var(--ui-text-sm)] sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
                        <div className="flex min-w-0 flex-col gap-1">
                            <dt className="text-muted-foreground">MCP 주소</dt>
                            <dd className="break-all">{server.url}</dd>
                        </div>
                        <div className="flex flex-col gap-1">
                            <dt className="text-muted-foreground">인증</dt>
                            <dd data-slot="mcp-auth">{rows === null ? <BadgeSlot /> : <StatusBadge tone={tools.tone} label={row === undefined ? "등록 전" : tools.label} />}</dd>
                        </div>
                        <div className="flex flex-col gap-1">
                            <dt className="text-muted-foreground">MCP 키</dt>
                            <dd><code>{server.name}</code></dd>
                        </div>
                        <div className="flex flex-col gap-1">
                            <dt className="text-muted-foreground">도메인 확인</dt>
                            <dd data-slot="mcp-domain">{rows === null ? <BadgeSlot /> : <StatusBadge tone={domain.tone} label={domain.label} />}</dd>
                        </div>
                    </dl>
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t px-5 py-3">
                    <Button variant="outline" size="sm" onClick={() => setSheet(true)}>
                        <RefreshCw />
                        {row === undefined ? "연결하기" : "다시 연결"}
                    </Button>
                    <Button variant="outline" size="sm" onClick={scan} disabled={row === undefined || busy !== null}>
                        <Search />
                        다시 스캔
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label="mcp.json 내려받기" onClick={() => download(server.name, server.url)}>
                        <Download />
                    </Button>
                    {note === null || sheet ? null : <span role="status" className="text-[length:var(--ui-text-sm)] text-muted-foreground">{note}</span>}
                </div>
            </section>
            <section aria-labelledby="tools-heading" className="flex flex-col gap-3">
                <span className="flex flex-wrap items-baseline gap-3">
                    <h2 id="tools-heading" className="text-[length:var(--ui-text-lg)] font-medium">도구</h2>
                    {row?.scan === undefined ? null : <span data-slot="last-checked" className="text-[length:var(--ui-text-sm)] text-muted-foreground">마지막 확인 {checkedLabel(row.scan.at)}</span>}
                </span>
                {findings.length === 0 ? null : <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)] text-destructive">{findings.map((text) => <li key={text}>{text}</li>)}</ul>}
                {toolList.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{row === undefined ? "커넥터를 연결하면 도구를 스캔해요." : "아직 찾은 도구가 없어요."}</p>
                    : (
                        <Table aria-label="도구" className="text-[length:var(--ui-text-sm)]">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>도구</TableHead>
                                    <TableHead className="w-40">게시 여부</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {toolList.map((tool) =>
                                {
                                    const shown = toolAvailability(tool.name, availability);

                                    return (
                                        <TableRow key={tool.name} data-tool={tool.name}>
                                            <TableCell className="whitespace-normal align-top">
                                                <span className="flex flex-col gap-1">
                                                    <span className="flex flex-wrap items-center gap-2">
                                                        <code className="font-medium">{tool.name}</code>
                                                        {tool.badges.map((badge) => <StatusBadge key={badge.label} tone={badge.tone} label={badge.label} />)}
                                                    </span>
                                                    {tool.description === undefined ? null : <span className="text-muted-foreground">{tool.description}</span>}
                                                    {tool.findings.map((text) => <span key={text} className="text-destructive">{text}</span>)}
                                                </span>
                                            </TableCell>
                                            <TableCell className="align-top" data-slot="tool-availability"><StatusBadge tone={shown.tone} label={shown.label} /></TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    )}
            </section>
            <ConnectSheet key={row?.connector.id ?? "none"} open={sheet} onOpenChange={setSheet} url={server.url} row={row} busy={busy} note={note} onScan={scan} onVerify={verify} onRegister={register} onConnect={connect} onDisconnect={disconnect} />
        </div>
    );
}
