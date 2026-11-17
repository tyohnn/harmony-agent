import { Schema } from "effect";

import { GET as appsGet } from "@/app/api/apps/route";
import { GET as connectionsGet } from "@/app/api/connections/route";
import type { ConnectionInfo } from "@/components/apps/connection";
import { ConnectionListing, type ConnectionRow } from "@/components/apps/connectionRows";
import { InstalledApp } from "@/lib/installedApps";
import { paths } from "@/lib/paths";

import { readRoute } from "../../_lib/route";

import { loadConnection } from "./loadApps";

/**
 * 상세 화면들의 연결 값(2026-11-17). 「내 연결」 화면을 걷고 상세의 커넥터 줄이 조직 연결과 내 연결을 함께 보이므로, 상세마다 내 연결 목록을 한 번 읽어
 * 앱 번호로 찾는다(`GET /api/connections?for=me`). 조직 소유자에게는 그 줄에 배포의 에이전트 계정이 함께 실린다.
 *
 * ⚠ 목록에 없는 앱은 지켜지지 않는 앱이라 내 연결이 없다(`undefined`). 목록을 읽지 못해도 `undefined` 다.
 */
export const loadMyConnections = async (): Promise<Readonly<Record<string, ConnectionRow>>> =>
{
    const sent = await readRoute(ConnectionListing, connectionsGet, paths.connectionsApi("me"), { params: {} });

    return sent.ok ? Object.fromEntries(sent.value.rows.map((row) => [row.appId, row])) : {};
};

/** 붙여 넣은 매니페스트처럼 스토어 · 카탈로그 · 조직 앱에 없는 설치한 앱의 상세(`/apps/<번호>`): 앱 · 조직 전체 연결 · 내 연결과 에이전트 계정 */
export interface InstalledAppPage
{
    readonly app: InstalledApp;
    readonly connection: ConnectionInfo | undefined;
    readonly mine: ConnectionRow | undefined;
}

/** 설치한 앱 목록. 읽지 못하면 `undefined` 다 */
export const loadInstalledList = async (): Promise<ReadonlyArray<InstalledApp> | undefined> =>
{
    const sent = await readRoute(Schema.Array(InstalledApp), appsGet, paths.appsApi(), { params: {} });

    return sent.ok ? sent.value : undefined;
};

export const loadInstalledApp = async (app: InstalledApp): Promise<InstalledAppPage> =>
{
    const [connection, mine] = await Promise.all([loadConnection(app.id), loadMyConnections()]);

    return { app, connection, mine: mine[app.id] };
};
