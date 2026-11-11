"use client";

import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Schema } from "effect";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { Link as LinkIcon } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { PendingTableRows } from "@/components/screen/Pending";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { StoreConnectorRow } from "@/lib/store";

import { AppConnection } from "./AppConnection";
import { ConnectionInfoSchema, type ConnectionInfo } from "./connection";
import { COLUMN_LABELS, KIND_LABELS, kindOf, sortRows, type ConnectorRow } from "./connectorRows";
import { LogoTile } from "./LogoTile";

/**
 * 커넥터 「내 항목」 표. 조직에 설치한 커넥터마다 연결 하나가 한 줄이고, 열은 커넥터 · 종류 · 조직 연결 · 내 연결이다. 다시 연결할 것이 맨 위다(`sortRows`).
 *
 * ⚠ 연결 칸의 단추는 `AppConnection` 그대로다. 연결하기 · 다시 연결하기 · 연결 끊기를 여기서 다시 짜지 않는다. 칸을 누른 뒤의 상태는 그 칸이 다시 읽고,
 *    줄의 차례는 표를 다시 읽을 때 바뀐다.
 * ⚠ 줄을 누르면 커넥터 상세로 간다. 칸 안의 단추 · 링크와, 칸이 띄운 창(포털)에서 올라온 누름은 가려낸다.
 * ⚠ 연결할 것이 없는 커넥터(`protected: false`)는 두 연결 칸에 「연결 안 해도 돼요」만 선다.
 * ⚠ 조직 연결은 연결마다 `GET /api/apps/[id]/oauth` 로 읽는다. 조직 전체를 모아 주는 창구는 없고(`/api/connections` 는 내 연결 · 채널의 연결뿐이다),
 *    줄 수만큼 병렬로 읽는다. 커넥터가 많아지면 창구를 더해야 한다.
 */
const MineRow = Schema.Struct({ appId: Schema.String, ...ConnectionInfoSchema.fields });

const Mine = Schema.Struct({ rows: Schema.Array(MineRow) });

/** 내 연결 목록에 없는 앱은 지켜지지 않는 앱이다(목록은 지켜지는 앱만 싣는다) */
const UNGUARDED: ConnectionInfo = { state: "not-connected", protected: false };

const readRows = async (): Promise<ReadonlyArray<ConnectorRow> | undefined> =>
{
    const [connectors, mine] = await Promise.all([
        read(Schema.Array(StoreConnectorRow), paths.storeConnectorsApi()),
        read(Mine, paths.connectionsApi("me")),
    ]);

    if (connectors === undefined)
    {
        return undefined;
    }

    const lines = connectors
        .filter((row) => row.installed)
        .flatMap((row) => row.connections.map(({ appId, label }) => ({ row, appId, name: label ?? row.connector.name })));
    const orgs = await Promise.all(lines.map(({ appId }) => read(ConnectionInfoSchema, paths.appConnectionApi(appId))));

    return lines.map(({ row, appId, name }, index): ConnectorRow => ({
        appId,
        slug: row.connector.slug,
        name,
        logo: row.connector.logo,
        kind: kindOf(row.connector.owner.kind),
        org: orgs[index],
        mine: mine === undefined ? undefined : mine.rows.find((found) => found.appId === appId) ?? UNGUARDED,
    }));
};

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

export function ConnectorsTable({ href = paths.connector, onRows, query = "" }: {
    /** 줄의 커넥터 상세 주소. 비우면 사용자 지정의 커넥터 상세(`paths.connector`)다 */
    readonly href?: (slug: string) => string;
    /**
     * 표가 줄을 읽으면 그 앱 번호들을 알린다. 읽지 못했으면 빈 목록이다. 아래의 「앱 연결」 목록이 표와 겹치는 연결 단추를 뺀다.
     * ⚠ 안정적인 함수(`useCallback`)를 넘긴다. 바뀌면 표를 다시 읽는다.
     */
    readonly onRows?: (appIds: ReadonlyArray<string>) => void;
    /** 위 줄의 검색어. 이름에 들어 있는 줄만 남긴다(대소문자를 가리지 않는다). 비우면 모두다 */
    readonly query?: string;
})
{
    const router = useRouter();
    const [rows, setRows] = useState<ReadonlyArray<ConnectorRow> | undefined | null>(null);

    const load = useCallback((): void =>
    {
        void readRows().then((read) =>
        {
            setRows(read);
            onRows?.(read?.map((row) => row.appId) ?? []);
        });
    }, [onRows]);

    useEffect(load, [load]);

    const sorted = useMemo(() =>
    {
        if (rows === null || rows === undefined)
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

    if (sorted !== null && sorted.length === 0)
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
        <Table aria-label="커넥터" aria-busy={sorted === null || undefined} data-slot="connectors-table">
            <TableHeader>
                <TableRow>
                    <TableHead>{COLUMN_LABELS.connector}</TableHead>
                    <TableHead>{COLUMN_LABELS.kind}</TableHead>
                    <TableHead>{COLUMN_LABELS.org}</TableHead>
                    <TableHead>{COLUMN_LABELS.mine}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {sorted === null
                    ? <PendingTableRows columns={4} />
                    : sorted.map((row) => (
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
