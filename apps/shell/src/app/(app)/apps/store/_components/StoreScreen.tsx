"use client";

import type { ReactNode } from "react";

import { matchesConnectorFilter, type ConnectorFilter } from "@os-playground/apps";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Link as LinkIcon } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { StoreAddButton, StoreCard, StoreCardGrid } from "@/components/store/StoreCard";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { type StoreAppView, type StoreConnectorRow } from "@/lib/store";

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

/** 만든 곳. 운영이 등록한 카탈로그 커넥터는 그 서비스의 이름이고, 내 조직이 등록한 것은 「내 조직」이다 */
const makerOf = (connector: StoreConnectorRow["connector"]): string => (connector.owner.kind === "publisher" ? "내 조직" : connector.name);

/** 커넥터 탐색의 카드. 스킬 탐색과 같은 프레임(`StoreCard`)이다. 설치한 커넥터는 초록 ✓, 아니면 「+」가 상세로 간다 */
function ConnectorCard({ row }: { readonly row: StoreConnectorRow })
{
    const { connector } = row;
    const href = paths.connector(connector.slug);

    return (
        <StoreCard
            mark="data-connector"
            markValue={connector.slug}
            href={href}
            tile={<LogoTile name={connector.name} src={connector.logo} />}
            name={connector.name}
            verified={connector.status === "verified" || connector.owner.kind === "platform"}
            description={connector.description}
            byline={`제작: ${makerOf(connector)}`}
            action={<StoreAddButton name={connector.name} href={href} installed={row.installed} tone="success" />}
        />
    );
}

function StoreConnectors({ rows, query, filter }: { readonly rows: ReadonlyArray<StoreConnectorRow> | undefined; readonly query: string; readonly filter: ConnectorFilter })
{
    if (rows === undefined)
    {
        return <ErrorText>커넥터를 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    const found = rows.filter((row) => row.connector.name.toLowerCase().includes(query.trim().toLowerCase()) && matchesConnectorFilter(row.connector, filter));

    if (found.length === 0)
    {
        if (filter.tag !== undefined || (filter.type !== undefined && filter.type !== "all"))
        {
            return <EmptyState media={<LinkIcon className="size-6" aria-hidden />} title="찾는 커넥터가 없어요" description="필터를 바꿔 보세요." />;
        }

        return query.trim() === ""
            ? <EmptyState media={<LinkIcon className="size-6" aria-hidden />} title="아직 게시된 커넥터가 없어요" />
            : <EmptyState media={<LinkIcon className="size-6" aria-hidden />} title={`「${query.trim()}」에 맞는 커넥터가 없어요`} description="다른 이름으로 찾아보세요." />;
    }

    return (
        <StoreCardGrid label="커넥터">
            {found.map((row) => <ConnectorCard key={row.connector.id} row={row} />)}
        </StoreCardGrid>
    );
}

/** 스토어의 한 종류(커넥터 또는 앱)가 오기 전의 화면. 같은 헤더에 카드 영역이 막대로 선다 */
export function StoreScreenPending({ kind, toolbar }: { readonly kind: StoreKind; readonly toolbar?: ReactNode })
{
    return (
        <ScreenFrame title={TITLES[kind]} toolbar={toolbar}>
            <StoreCardsPending label={TITLES[kind]} />
        </ScreenFrame>
    );
}

/** 프레임 없이 스토어 한 종류의 카드만. 사용자 지정의 커넥터 탭이 공통 프레임 안에 끼운다 */
export function StoreBody({ data, query = "", filter = {} }: { readonly data: StoreData; readonly query?: string; /** 커넥터 탐색의 필터. 앱에는 걸리지 않는다 */ readonly filter?: ConnectorFilter })
{
    return data.kind === "connectors" ? <StoreConnectors rows={data.rows} query={query} filter={filter} /> : <StoreApps rows={data.rows} query={query} />;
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
