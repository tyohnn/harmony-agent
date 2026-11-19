import { Schema } from "effect";

import { GET as appsGet } from "@/app/api/apps/route";
import type { ConnectionInfo } from "@/components/apps/connection";
import { InstalledApp } from "@/lib/installedApps";
import { paths } from "@/lib/paths";

import { readRoute } from "../../_lib/route";

import { loadConnection } from "./loadApps";

/** 붙여 넣은 매니페스트처럼 스토어 · 카탈로그 · 조직 앱에 없는 설치한 앱의 상세(`/apps/<번호>`): 앱과 내 연결 */
export interface InstalledAppPage
{
    readonly app: InstalledApp;
    readonly connection: ConnectionInfo | undefined;
}

/** 설치한 앱 목록. 읽지 못하면 `undefined` 다 */
export const loadInstalledList = async (): Promise<ReadonlyArray<InstalledApp> | undefined> =>
{
    const sent = await readRoute(Schema.Array(InstalledApp), appsGet, paths.appsApi(), { params: {} });

    return sent.ok ? sent.value : undefined;
};

export const loadInstalledApp = async (app: InstalledApp): Promise<InstalledAppPage> =>
{
    return { app, connection: await loadConnection(app.id) };
};
