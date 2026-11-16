"use client";

import { useMemo, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";
import { Badge } from "@os-playground/ui/components/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { Link as LinkIcon } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";

import { AppConnection } from "./AppConnection";
import type { ConnectionInfo } from "./connection";
import { COLUMN_LABELS, KIND_LABELS, sortRows, type ConnectorRow } from "./connectorRows";
import { LogoTile, LogoTilePending } from "./LogoTile";

/**
 * 커넥터 「내 항목」 표. 조직에 설치한 커넥터마다 연결 하나가 한 줄이고, 열은 커넥터 · 종류 · 조직 연결 · 내 연결이다. 다시 연결할 것이 맨 위다(`sortRows`).
 *
 * ⚠ 연결 칸의 단추는 `AppConnection` 그대로다. 연결하기 · 다시 연결하기 · 연결 끊기를 여기서 다시 짜지 않는다.
 * ⚠ 줄을 누르면 커넥터 상세로 간다. 칸 안의 단추 · 링크와, 칸이 띄운 창(포털)에서 올라온 누름은 가려낸다.
 * ⚠ 연결할 것이 없는 커넥터(`protected: false`)는 두 연결 칸에 「연결 안 해도 돼요」만 선다.
 * ⚠ **줄은 서버가 읽어 넘긴다**(`rows`, `apps/_lib/loadConnectors.ts`). 조직 연결은 연결마다 `GET /api/apps/[id]/oauth` 로 읽고(조직 전체를 모아 주는 창구는 없다),
 *    서버가 줄 수만큼 함께 읽는다(`Promise.all`). 칸의 단추(연결 끊기 · 키 저장)는 Server Action 이라 서버가 다시 그리면 줄이 바뀐다(2026-11-12).
 */
function Cell({ info, appId, name, holder }: { readonly info: ConnectionInfo | undefined; readonly appId: string; readonly name: string; readonly holder?: "me" })
{
    if (info === undefined)
    {
        return <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">불러오지 못했어요</span>;
    }

    if (!info.protected)
    {
        return <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">연결 안 해도 돼요</span>;
    }

    return <AppConnection appId={appId} appName={name} {...(holder === undefined ? {} : { holder })} initial={info} />;
}

export function ConnectorsTable({ rows, href = paths.connector, query = "" }: {
    /** 서버가 읽은 줄. 읽지 못했으면 `undefined` 다 */
    readonly rows: ReadonlyArray<ConnectorRow> | undefined;
    /** 줄의 커넥터 상세 주소. 비우면 사용자 지정의 커넥터 상세(`paths.connector`)다 */
    readonly href?: (slug: string) => string;
    /** 위 줄의 검색어. 이름에 들어 있는 줄만 남긴다(대소문자를 가리지 않는다). 비우면 모두다 */
    readonly query?: string;
})
{
    const router = useRouter();

    const sorted = useMemo(() =>
    {
        if (rows === undefined)
        {
            return rows;
        }

        const needle = query.trim().toLowerCase();

        return sortRows(needle === "" ? rows : rows.filter((row) => row.name.toLowerCase().includes(needle)));
    }, [rows, query]);

    if (sorted === undefined)
    {
        return <ErrorText>커넥터를 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    if (sorted.length === 0)
    {
        return query.trim() === ""
            ? <EmptyState media={<LinkIcon className="size-6" aria-hidden />} title="아직 설치한 커넥터가 없어요" />
            : <EmptyState media={<LinkIcon className="size-6" aria-hidden />} title={`「${query.trim()}」에 맞는 커넥터가 없어요`} description="다른 이름으로 찾아보세요." />;
    }

    const open = (event: MouseEvent<HTMLTableRowElement>, slug: string): void =>
    {
        const target = event.target;

        // ⚠ 창(포털)에서 올라온 누름은 이 줄의 DOM 안이 아니다. 칸의 단추 · 링크도 줄의 누름이 아니다
        if (!(target instanceof Element) || !event.currentTarget.contains(target) || target.closest("button, a, input") !== null)
        {
            return;
        }

        router.push(href(slug));
    };

    return (
        <Table aria-label="커넥터" data-slot="connectors-table">
            <TableHeader>
                <TableRow>
                    <TableHead>{COLUMN_LABELS.connector}</TableHead>
                    <TableHead>{COLUMN_LABELS.kind}</TableHead>
                    <TableHead>{COLUMN_LABELS.org}</TableHead>
                    <TableHead>{COLUMN_LABELS.mine}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {sorted.map((row) => (
                    <TableRow key={row.appId} data-app={row.appId} className="cursor-pointer" onClick={(event) => open(event, row.slug)}>
                        <TableCell>
                            <span className="flex items-center gap-3">
                                <LogoTile name={row.name} src={row.logo} />
                                <Link href={href(row.slug)} className="font-medium underline-offset-4 hover:underline">{row.name}</Link>
                            </span>
                        </TableCell>
                        <TableCell>{row.kind === "own" ? <Badge variant="outline">{KIND_LABELS.own}</Badge> : <span className="text-muted-foreground">{KIND_LABELS.builtin}</span>}</TableCell>
                        <TableCell><Cell info={row.org} appId={row.appId} name={`${row.name} 조직 연결`} /></TableCell>
                        <TableCell><Cell info={row.mine} appId={row.appId} name={`${row.name} 내 연결`} holder="me" /></TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

/**
 * 커넥터 표가 오기 전의 얼굴. 채운 표(`ConnectorsTable`)와 같은 표 · 같은 머리 · 같은 첫 칸(로고 타일 + 이름)이고, 값 자리만 막대로 선다.
 * ⚠ 위 줄(`내 항목 / 탐색`)은 프레임이 그리므로 여기에는 없다. 보는 쪽을 모르는 동안에는 「내 항목」의 표가 선다.
 */
export function ConnectorsTablePending()
{
    return (
        <Table aria-label="커넥터" aria-busy data-slot="connectors-table">
            <TableHeader>
                <TableRow>
                    <TableHead>{COLUMN_LABELS.connector}</TableHead>
                    <TableHead>{COLUMN_LABELS.kind}</TableHead>
                    <TableHead>{COLUMN_LABELS.org}</TableHead>
                    <TableHead>{COLUMN_LABELS.mine}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {[7, 5].map((length) => (
                    <TableRow key={length} aria-hidden data-pending="">
                        <TableCell>
                            <span className="flex items-center gap-3">
                                <LogoTilePending />
                                <span className="font-medium"><PendingText length={length} /></span>
                            </span>
                        </TableCell>
                        <TableCell><PendingText length={6} /></TableCell>
                        <TableCell><PendingText length={14} /></TableCell>
                        <TableCell><PendingText length={14} /></TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
