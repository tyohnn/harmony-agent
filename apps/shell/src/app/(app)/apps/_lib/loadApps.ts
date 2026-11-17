import { Schema } from "effect";

import { GET as appsGet } from "@/app/api/apps/route";
import { GET as appOpenGet } from "@/app/api/apps/[id]/open/route";
import { GET as appOauthGet } from "@/app/api/apps/[id]/oauth/route";
import { GET as storeAppGet } from "@/app/api/store/apps/[slug]/route";
import { GET as storeAppFilesGet } from "@/app/api/store/apps/[slug]/files/route";
import { GET as storeAppsGet } from "@/app/api/store/apps/route";
import { GET as skillUsageGet } from "@/app/api/store/skill-usage/route";
import { ConnectionInfoSchema, type ConnectionInfo } from "@/components/apps/connection";
import type { ConnectionRow } from "@/components/apps/connectionRows";
import { InstalledApp } from "@/lib/installedApps";
import { paths } from "@/lib/paths";
import { ListingFiles, OpenTargetView, StoreAppView, StoreSkillUsage } from "@/lib/store";

import { readRoute } from "../../_lib/route";

import { loadMyConnections } from "./loadInstalled";

/**
 * 앱 화면들이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 줄마다 읽던 연결(`GET /api/apps/:id/oauth`)은 서버가 한 번에 모아 읽는다(`Promise.all`). 연결을 읽지 못한 줄은 `connection` 이 `undefined` 이고 그 줄의 단추만 한 줄로 알린다.
 * ⚠ 앱 목록 · 스토어 앱 · 앱 하나를 읽지 못하면 `undefined` 다. 화면이 한 줄로 알린다.
 */
export interface InstalledAppRow
{
    readonly app: InstalledApp;
    /** 조직 전체 연결. 읽지 못했으면 `undefined` */
    readonly connection: ConnectionInfo | undefined;
}

/** 앱 하나의 연결. `holder` 를 주면 그 주인의 연결이고 비우면 조직 전체 연결이다. 읽지 못하면 `undefined` 다 */
export const loadConnection = async (appId: string, holder?: string): Promise<ConnectionInfo | undefined> =>
{
    const sent = await readRoute(ConnectionInfoSchema, appOauthGet, paths.appConnectionApi(appId, holder), { params: { id: appId } });

    return sent.ok ? sent.value : undefined;
};

export const loadInstalledApps = async (): Promise<ReadonlyArray<InstalledAppRow> | undefined> =>
{
    const sent = await readRoute(Schema.Array(InstalledApp), appsGet, paths.appsApi(), { params: {} });

    if (!sent.ok)
    {
        return undefined;
    }

    const connections = await Promise.all(sent.value.map((app) => loadConnection(app.id)));

    return sent.value.map((app, index) => ({ app, connection: connections[index] }));
};

export const loadStoreApps = async (): Promise<ReadonlyArray<StoreAppView> | undefined> =>
{
    const sent = await readRoute(Schema.Array(StoreAppView), storeAppsGet, paths.storeAppsApi(), { params: {} });

    return sent.ok ? sent.value : undefined;
};

export interface StoreAppPage
{
    readonly row: StoreAppView;
    /** 설치했고 새 버전을 기다리지 않을 때의 조직 전체 연결. 아니면 연결할 수 없어 읽지 않는다 */
    readonly connection: ConnectionInfo | undefined;
    /** 「관련 앱」: 같은 카테고리의 다른 스토어 앱이 먼저인 스토어 앱들. 읽지 못했으면 비어 있다 */
    readonly related: ReadonlyArray<StoreAppView>;
    /** 내 연결과 에이전트 계정(2026-11-17). 설치하지 않았거나 지켜지지 않는 앱이면 없다 */
    readonly mine: ConnectionRow | undefined;
}

/** 관련 앱의 차례: 이 앱을 빼고 카테고리가 겹치는 앱이 먼저, 그다음 설치 수의 차례 */
export const relatedApps = (rows: ReadonlyArray<StoreAppView>, self: StoreAppView): ReadonlyArray<StoreAppView> =>
{
    const mine = new Set([...(self.read.categories ?? []), ...(self.read.category === undefined ? [] : [self.read.category])]);
    const overlaps = (row: StoreAppView): number => [...(row.read.categories ?? []), ...(row.read.category === undefined ? [] : [row.read.category])].filter((category) => mine.has(category)).length;

    return rows.filter((row) => row.listing.slug !== self.listing.slug).sort((a, b) => overlaps(b) - overlaps(a) || b.installs - a.installs);
};

const NONE: Readonly<Record<string, ConnectionRow>> = {};

/**
 * 스토어의 앱 하나. 앱과 관련 앱을 함께 읽고, 설치해서 연결할 수 있는 앱이면 이어서 연결을 읽는다(앱 번호가 앱에서 나오는 한 걸음이다).
 */
export const loadStoreApp = async (slug: string): Promise<StoreAppPage | undefined> =>
{
    const [row, all] = await Promise.all([
        readRoute(StoreAppView, storeAppGet, paths.storeAppApi(slug), { params: { slug } }),
        loadStoreApps(),
    ]);

    if (!row.ok)
    {
        return undefined;
    }

    const connectable = row.value.installed !== undefined && !row.value.installed.outdated;
    const [connection, mine] = connectable ? await Promise.all([loadConnection(row.value.listing.slug), loadMyConnections()]) : [undefined, NONE];

    return {
        row: row.value,
        connection,
        mine: mine[row.value.listing.slug],
        related: relatedApps(all ?? [], row.value),
    };
};

/** 스킬 탐색에서 온 상세(`?from=skills`)의 이 조직 최근 30일 사용 현황. 호출 기록이 없거나 읽지 못하면 `undefined` 다 */
export const loadStoreUsage = async (slug: string): Promise<{ readonly adopters: number; readonly runs: number } | undefined> =>
{
    const sent = await readRoute(StoreSkillUsage, skillUsageGet, paths.storeSkillUsageApi(), { params: {} });

    return sent.ok ? sent.value.usage[slug] : undefined;
};

/** 스토어 앱의 지금 버전의 파일(「파일」 탭). 게시되지 않았거나 읽지 못하면 `undefined` 다 */
export const loadListingFiles = async (slug: string): Promise<ListingFiles | undefined> =>
{
    const sent = await readRoute(ListingFiles, storeAppFilesGet, paths.storeAppFilesApi(slug), { params: { slug } });

    return sent.ok ? sent.value : undefined;
};

/** 딥링크 「앱 열기」의 목적지. 설치했으면 첫 메시지를 채워 주고, 설치하지 않았으면 스토어로 보낸다. 읽지 못하면 `undefined` 다 */
export const loadOpenTarget = async (id: string, prompt: string | undefined): Promise<OpenTargetView | undefined> =>
{
    const sent = await readRoute(OpenTargetView, appOpenGet, paths.appOpenApi(id, prompt), { params: { id } });

    return sent.ok ? sent.value : undefined;
};
