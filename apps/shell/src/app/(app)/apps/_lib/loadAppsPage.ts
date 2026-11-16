import type { ViewParams } from "@/components/customize/view";
import type { OrgAppView } from "@/lib/orgAppsApi";
import type { ReviewQueue } from "@/lib/skillsApi";
import type { StoreAppView, StoreConnectorRow } from "@/lib/store";

import { loadReviewQueue, loadStoreSkills, type StoreSkills } from "../../skills/_lib/loadSkills";

import { loadInstalledApps, loadStoreApps, type InstalledAppRow } from "./loadApps";
import { loadMyConnectors, loadStoreConnectors, type MyConnectorsView } from "./loadConnectors";
import { loadOrgApps } from "./loadOrgApp";

/**
 * 「앱」 화면(2026-11-16)의 「내 항목 / 스토어」 가운데 지금 보는 쪽이 처음 그릴 값. 보지 않는 쪽 · 갈래는 읽지 않는다.
 *
 * - 내 항목: 설치한 앱(줄마다의 연결) · 조직 앱 · 스킬의 심사 대기 · 「내 연결」(커넥터 표와 앱 연결)을 함께 읽는다.
 * - 스토어: 갈래(`?kind=`)마다 앱 · 커넥터 · 스킬 가운데 하나를 읽는다.
 */
export type StoreView =
    | { readonly kind: "apps"; readonly rows: ReadonlyArray<StoreAppView> | undefined }
    | { readonly kind: "connectors"; readonly rows: ReadonlyArray<StoreConnectorRow> | undefined }
    | { readonly kind: "skills"; readonly data: StoreSkills };

export type AppsData =
    | {
        readonly kind: "mine";
        readonly apps: ReadonlyArray<InstalledAppRow> | undefined;
        readonly orgApps: ReadonlyArray<OrgAppView> | undefined;
        readonly queue: ReviewQueue | undefined;
        readonly connections: MyConnectorsView;
    }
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

    const [apps, orgApps, queue, connections] = await Promise.all([loadInstalledApps(), loadOrgApps(), loadReviewQueue(), loadMyConnectors()]);

    return { kind: "mine", apps, orgApps, queue, connections };
};
