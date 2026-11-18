import { Schema } from "effect";

import { GET as agentsGet } from "@/app/api/agents/route";
import { GET as toolPermissionsGet } from "@/app/api/apps/[id]/tool-permissions/route";
import { GET as connectionsGet } from "@/app/api/connections/route";
import { GET as storeConnectorGet } from "@/app/api/store/connectors/[slug]/route";
import { GET as storeConnectorsGet } from "@/app/api/store/connectors/route";
import type { ConnectionInfo } from "@/components/apps/connection";
import { ConnectionListing, type ConnectionRow } from "@/components/apps/connectionRows";
import { kindOf, usersOf, type ConnectorRow, type PanelUser } from "@/components/apps/connectorRows";
import { AgentRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { StoreConnectorRow } from "@/lib/store";
import { ToolPermissionStateSchema, type ToolPermissionState } from "@/lib/toolPermissionsApi";

import { readRoute } from "../../_lib/route";

import { loadConnection } from "./loadApps";

/**
 * 커넥터 화면들이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 줄마다 · 연결마다 읽던 것(연결 · 도구 권한)은 서버가 한 번에 모아 읽는다(`Promise.all`). 옛 화면은 목록을 읽고 나서야 줄마다 읽는 폭포였다.
 *    앱 번호가 목록에서 나오므로 두 걸음이 남지만 각 걸음 안에서는 모두 함께 읽는다.
 * ⚠ 하나를 읽지 못해도 화면을 세운다. 그 칸이 「불러오지 못했어요」를 보이고 나머지는 그대로다.
 */
export const loadStoreConnectors = async (): Promise<ReadonlyArray<StoreConnectorRow> | undefined> =>
{
    const sent = await readRoute(Schema.Array(StoreConnectorRow), storeConnectorsGet, paths.storeConnectorsApi(), { params: {} });

    return sent.ok ? sent.value : undefined;
};

/** 사용자 지정 › 커넥터 › 내 항목: 설치한 커넥터의 표와 내 연결 목록(「앱 연결」). 표를 읽지 못하면 `rows` 가 `undefined` 다 */
export interface MyConnectorsView
{
    readonly rows: ReadonlyArray<ConnectorRow> | undefined;
    readonly listing: Sent<ConnectionListing>;
}

/** 내 연결 목록에 없는 앱은 지켜지지 않는 앱이다(목록은 지켜지는 앱만 싣는다) */
const UNGUARDED: ConnectionInfo = { state: "not-connected", protected: false };

export const loadMyConnectors = async (): Promise<MyConnectorsView> =>
{
    const [connectors, listing] = await Promise.all([
        loadStoreConnectors(),
        readRoute(ConnectionListing, connectionsGet, paths.connectionsApi("me"), { params: {} }),
    ]);

    if (connectors === undefined)
    {
        return { rows: undefined, listing };
    }

    const lines = connectors
        .filter((row) => row.installed)
        .flatMap((row) => row.connections.map(({ appId, label }) => ({ row, appId, name: label ?? row.connector.name })));
    const orgs = await Promise.all(lines.map(({ appId }) => loadConnection(appId)));
    const mine = (appId: string): ConnectionRow | ConnectionInfo | undefined => (listing.ok ? listing.value.rows.find((found) => found.appId === appId) ?? UNGUARDED : undefined);

    return {
        listing,
        rows: lines.map(({ row, appId, name }, index): ConnectorRow => ({
            appId,
            slug: row.connector.slug,
            name,
            logo: row.connector.logo,
            kind: kindOf(row.connector.owner.kind),
            org: orgs[index],
            mine: mine(appId),
        })),
    };
};

/** 커넥터 상세: 커넥터와 연결마다의 연결 상태 · 도구 권한, 그리고 이 커넥터를 쓰는 에이전트 */
export interface ConnectorPage
{
    readonly row: StoreConnectorRow;
    /** 연결(앱 번호)마다의 조직 전체 연결. 읽지 못했으면 `undefined` 다 */
    readonly connections: Readonly<Record<string, ConnectionInfo | undefined>>;
    /** 연결마다의 도구 권한. 설치한 커넥터에서만 읽고 읽지 못했으면 `undefined` 다 */
    readonly permissions: Readonly<Record<string, ToolPermissionState | undefined>>;
    readonly users: ReadonlyArray<PanelUser>;
}

const loadToolPermissions = async (appId: string): Promise<ToolPermissionState | undefined> =>
{
    const sent = await readRoute(ToolPermissionStateSchema, toolPermissionsGet, paths.appToolPermissionsApi(appId), { params: { id: appId } });

    return sent.ok ? sent.value : undefined;
};

const loadAgentUsers = async (appId: string): Promise<ReadonlyArray<PanelUser>> =>
{
    const sent = await readRoute(Schema.Array(AgentRow), agentsGet, paths.agentsApi(), { params: {} });

    return sent.ok ? usersOf(sent.value, appId) : [];
};

export const loadConnector = async (slug: string): Promise<ConnectorPage | undefined> =>
{
    const sent = await readRoute(StoreConnectorRow, storeConnectorGet, paths.storeConnectorApi(slug), { params: { slug } });

    if (!sent.ok)
    {
        return undefined;
    }

    const row = sent.value;
    const appIds = row.installed ? row.connections.map(({ appId }) => appId) : [];
    const withTools = row.installed && row.scan?.listed === true;
    const [connections, permissions, users] = await Promise.all([
        Promise.all(appIds.map((appId) => loadConnection(appId))),
        Promise.all(appIds.map((appId) => (withTools ? loadToolPermissions(appId) : undefined))),
        // 가운데 버전의 「이 커넥터를 쓰는 에이전트」는 연결이 하나일 때만 선다
        appIds.length === 1 ? loadAgentUsers(appIds[0] ?? "") : [],
    ]);

    return {
        row,
        connections: Object.fromEntries(appIds.map((appId, index) => [appId, connections[index]])),
        permissions: Object.fromEntries(appIds.map((appId, index) => [appId, permissions[index]])),
        users,
    };
};

/** 사용자 지정 › 커넥터의 「내 항목 / 스토어」 가운데 지금 보는 쪽이 처음 그릴 값. 보지 않는 쪽은 읽지 않는다 */
export type ConnectorsData =
    | { readonly kind: "mine"; readonly view: MyConnectorsView }
    | { readonly kind: "store"; readonly rows: ReadonlyArray<StoreConnectorRow> | undefined };

export const loadConnectorsData = async (view: "mine" | "store"): Promise<ConnectorsData> =>
    (view === "mine" ? { kind: "mine", view: await loadMyConnectors() } : { kind: "store", rows: await loadStoreConnectors() });
