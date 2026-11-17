import type { ViewParams } from "@/components/customize/view";
import type { OrgAppView } from "@/lib/orgAppsApi";
import type { StoreAppView, StoreConnectorRow } from "@/lib/store";

import { loadReviewQueue, loadStoreSkills, type StoreSkills } from "../../skills/_lib/loadSkills";

import { loadInstalledApps, loadStoreApps, type InstalledAppRow } from "./loadApps";
import { loadStoreConnectors } from "./loadConnectors";
import { loadOrgApps } from "./loadOrgApp";

/**
 * 「앱」 화면들(2026-11-16, 2026-11-17 에 실물 Claude 의 플러그인 화면으로 다시 짰다)이 처음 그릴 값. 보지 않는 쪽 · 갈래는 읽지 않는다.
 *
 * - 첫 화면(`/apps`): 설치한 앱(줄마다의 연결) · 조직 앱과, 「많이 쓰는 앱」의 스토어 앱 · 커넥터를 함께 읽는다.
 * - 「내 앱」 모두 보기(`/apps/mine`): 설치한 앱 · 조직 앱과, 줄의 출처를 지을 스토어 앱 · 커넥터를 읽는다. 스킬의 심사 대기(`/apps/review`)는 제 화면이 읽고, 심사자인지만 함께 읽어 제목 옆 `···` 에 「스킬 심사」를 세운다. 내 연결은 앱마다의 상세가 읽는다(`loadInstalled.ts`).
 * - 스토어(`?view=store`): 갈래(`?kind=`)마다 앱 · 커넥터 · 스킬 가운데 하나를 읽는다.
 */
export type StoreView =
    | { readonly kind: "apps"; readonly rows: ReadonlyArray<StoreAppView> | undefined }
    | { readonly kind: "connectors"; readonly rows: ReadonlyArray<StoreConnectorRow> | undefined }
    | { readonly kind: "skills"; readonly data: StoreSkills };

/** 설치한 것과, 줄의 출처 · 「많이 쓰는 앱」을 지을 스토어의 값 */
export interface InstalledData
{
    readonly apps: ReadonlyArray<InstalledAppRow> | undefined;
    readonly orgApps: ReadonlyArray<OrgAppView> | undefined;
    readonly storeApps: ReadonlyArray<StoreAppView> | undefined;
    readonly storeConnectors: ReadonlyArray<StoreConnectorRow> | undefined;
    /** 스킬의 심사 대기를 읽을 수 있는 사람(심사자)인가. 「앱」 제목 옆 `···` 에 「스킬 심사」가 선다 */
    readonly reviewer: boolean;
}

export type MyAppsData = InstalledData;

export type AppsData =
    | ({ readonly kind: "index" } & InstalledData)
    | { readonly kind: "store"; readonly store: StoreView };

const loadStore = async (kind: ViewParams["kind"]): Promise<StoreView> =>
{
    switch (kind)
    {
        case "connectors":
            return { kind, rows: await loadStoreConnectors() };
        case "skills":
            return { kind, data: await loadStoreSkills() };
        default:
            return { kind: "apps", rows: await loadStoreApps() };
    }
};

export const loadAppsData = async (params: ViewParams): Promise<AppsData> =>
{
    if (params.view === "store")
    {
        return { kind: "store", store: await loadStore(params.kind) };
    }

    return { kind: "index", ...await loadInstalledData() };
};

const loadInstalledData = async (): Promise<InstalledData> =>
{
    const [apps, orgApps, storeApps, storeConnectors, queue] = await Promise.all([loadInstalledApps(), loadOrgApps(), loadStoreApps(), loadStoreConnectors(), loadReviewQueue()]);

    return { apps, orgApps, storeApps, storeConnectors, reviewer: queue !== undefined };
};

export const loadMyAppsData = loadInstalledData;
