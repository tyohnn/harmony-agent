import { cache } from "react";

import type { AppPermission } from "@os-playground/apps";

import type { ListingFiles, SkillListingRow, StandaloneSkillView } from "@/lib/store";
import type { StandaloneFiles } from "@/lib/skillsApi";
import type { ToolPermissionState } from "@/lib/toolPermissionsApi";
import { loadOrgSkills, loadStandalone, type OrgSkillEntry } from "@/app/(app)/skills/_lib/loadSkills";

import { loadListingFiles, loadStoreApp, type StoreAppPage } from "../../_lib/loadApps";
import { loadConnector, loadStoreConnectors, loadToolPermissions, type ConnectorPage } from "../../_lib/loadConnectors";
import { loadInstalledApp, loadInstalledList, type InstalledAppPage } from "../../_lib/loadInstalled";
import { loadOrgApp, type OrgAppPage } from "../../_lib/loadOrgApp";

/**
 * 앱 상세(`/apps/<번호>`, 2026-11-17)가 그리는 값. 번호 하나로 무엇인지 찾아 그 갈래의 값을 함께 읽는다.
 *
 * 찾는 차례: 이 조직의 설치(조직 앱 · 스토어 앱 · 커넥터의 연결 · 붙여 넣은 앱) → 스토어에 게시된 앱(슬러그) → 커넥터 카탈로그(슬러그) → 스토어의 독립 스킬(게시 줄 번호).
 *
 * ⚠ 머리(레이아웃)와 탭(페이지)이 같은 요청에서 함께 읽으므로 요청 하나에 한 번만 읽는다(`cache`). 탭을 옮기면 레이아웃은 다시 그리지 않아 페이지만 읽는다.
 * ⚠ 커넥터의 연결(앱 번호가 `linear-ab12` 처럼 슬러그와 다를 수 있다)은 그 커넥터의 상세로 연다. 같은 커넥터의 연결이 줄마다 선다.
 * ⚠ 조직 앱은 스킬마다의 버전과 파일을 함께 읽는다. 머리의 「파일 · N」이 그 수를 센다.
 */
export type AppDetail =
    | {
        readonly kind: "store";
        readonly id: string;
        readonly page: StoreAppPage;
        readonly files: ListingFiles | undefined;
        /** 설치했으면 지금 허용한 권한. 설치 목록을 읽지 못했으면 `undefined` 다 */
        readonly granted: ReadonlyArray<AppPermission> | undefined;
    }
    | { readonly kind: "connector"; readonly id: string; readonly page: ConnectorPage }
    | {
        readonly kind: "org";
        readonly id: string;
        readonly page: Extract<OrgAppPage, { readonly kind: "found" }>;
        readonly skills: ReadonlyArray<OrgSkillEntry>;
        /** 이은 커넥터의 도구 권한. 잇지 않았거나 도구를 모르면 `undefined` 다 */
        readonly permissions: ToolPermissionState | undefined;
    }
    | { readonly kind: "installed"; readonly id: string; readonly page: InstalledAppPage }
    | { readonly kind: "standalone"; readonly id: string; readonly row: StandaloneSkillView; readonly files: StandaloneFiles | undefined }
    | { readonly kind: "missing"; readonly id: string };

export type { OrgSkillEntry, SkillListingRow };

const orgDetail = async (id: string, page: Extract<OrgAppPage, { readonly kind: "found" }>): Promise<AppDetail> =>
{
    const attached = page.connectors?.find((row) => row.connector.id === page.detail.connectorId);
    const [skills, permissions] = await Promise.all([
        loadOrgSkills(page.detail.skillRows.map((row) => row.id)),
        page.detail.connected && attached?.scan?.listed === true ? loadToolPermissions(id) : undefined,
    ]);

    return { kind: "org", id, page, skills, permissions };
};

const storeDetail = async (id: string, page: StoreAppPage, granted: ReadonlyArray<AppPermission> | undefined): Promise<AppDetail> =>
    ({ kind: "store", id, page, files: await loadListingFiles(page.row.listing.slug), granted });

/** 설치한 커넥터의 연결이면 그 커넥터의 슬러그를 찾아 커넥터 상세로 연다 */
const connectionDetail = async (id: string): Promise<AppDetail | undefined> =>
{
    const slug = (await loadStoreConnectors())?.find((row) => row.connections.some((connection) => connection.appId === id))?.connector.slug;
    const page = slug === undefined ? undefined : await loadConnector(slug);

    return page === undefined ? undefined : { kind: "connector", id, page };
};

export const loadAppDetail = cache(async (id: string): Promise<AppDetail> =>
{
    const [installed, org] = await Promise.all([loadInstalledList(), loadOrgApp(id)]);

    if (org.kind === "found")
    {
        return orgDetail(id, org);
    }

    const app = installed?.find((row) => row.id === id);

    if (app !== undefined)
    {
        const found = app.kind === "listing" || app.kind === "version"
            ? await loadStoreApp(id).then((page) => (page === undefined ? undefined : storeDetail(id, page, app.granted)))
            : app.kind === "connector" ? await connectionDetail(id) : undefined;

        return found ?? { kind: "installed", id, page: await loadInstalledApp(app) };
    }

    const [store, connector, standalone] = await Promise.all([loadStoreApp(id), loadConnector(id), loadStandalone(id)]);

    if (store !== undefined)
    {
        return storeDetail(id, store, undefined);
    }

    if (connector !== undefined)
    {
        return { kind: "connector", id, page: connector };
    }

    return standalone.row === undefined ? { kind: "missing", id } : { kind: "standalone", id, row: standalone.row, files: standalone.files };
});
