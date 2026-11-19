import { Schema } from "effect";

import { GET as toolPermissionsGet } from "@/app/api/apps/[id]/tool-permissions/route";
import { GET as appToolsGet } from "@/app/api/apps/[id]/tools/route";
import { GET as storeConnectorGet } from "@/app/api/store/connectors/[slug]/route";
import { GET as storeConnectorsGet } from "@/app/api/store/connectors/route";
import type { ConnectionInfo } from "@/components/apps/connection";
import type { ConnectionRow } from "@/components/apps/connectionRows";
import { paths } from "@/lib/paths";
import { StoreConnectorRow } from "@/lib/store";
import { ToolPermissionStateSchema, type ToolPermissionState } from "@/lib/toolPermissionsApi";

import { readRoute } from "../../_lib/route";

import { loadConnection } from "./loadApps";
import { loadMyConnections } from "./loadInstalled";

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

/** 커넥터 상세: 커넥터와 연결마다의 연결 상태 · 도구 권한, 그리고 이 커넥터를 쓰는 에이전트 */
export interface ConnectorPage
{
    readonly row: StoreConnectorRow;
    /** 연결(앱 번호)마다의 조직 전체 연결. 읽지 못했으면 `undefined` 다 */
    readonly connections: Readonly<Record<string, ConnectionInfo | undefined>>;
    /** 연결마다의 도구 권한. 설치한 커넥터에서만 읽고 읽지 못했으면 `undefined` 다 */
    readonly permissions: Readonly<Record<string, ToolPermissionState | undefined>>;
    /** 연결마다의 내 연결과 에이전트 계정(2026-11-17, 커넥터 줄을 펼친 자리와 권한 탭). 지켜지지 않는 연결은 없다 */
    readonly mine: Readonly<Record<string, ConnectionRow>>;
    /** 연결된 연결마다 앱 서버가 지금 내는 도구 이름 모두(실물 Claude 의 펼친 줄 「도구」). 연결하지 않았거나 읽지 못했으면 없다 */
    readonly liveTools: Readonly<Record<string, ReadonlyArray<string>>>;
}

const ToolNames = Schema.Struct({ names: Schema.Array(Schema.String) });

/** 연결된 앱의 도구 이름. 서버에 닿지 않으면 `undefined` 이고 줄은 스캔한 도구로 돌아간다 */
const loadToolNames = async (appId: string): Promise<ReadonlyArray<string> | undefined> =>
{
    const sent = await readRoute(ToolNames, appToolsGet, paths.appToolsApi(appId), { params: { id: appId } });

    return sent.ok ? sent.value.names : undefined;
};

export const loadToolPermissions = async (appId: string): Promise<ToolPermissionState | undefined> =>
{
    const sent = await readRoute(ToolPermissionStateSchema, toolPermissionsGet, paths.appToolPermissionsApi(appId), { params: { id: appId } });

    return sent.ok ? sent.value : undefined;
};

const NO_CONNECTIONS: Readonly<Record<string, ConnectionRow>> = {};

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
    const [connections, permissions, mine] = await Promise.all([
        Promise.all(appIds.map((appId) => loadConnection(appId))),
        Promise.all(appIds.map((appId) => (withTools ? loadToolPermissions(appId) : undefined))),
        appIds.length === 0 ? NO_CONNECTIONS : loadMyConnections(),
    ]);

    // ⚠ 도구 이름은 연결된 연결만 앱 서버에 묻는다. 연결하기 전에는 두드릴 까닭이 없다
    const connected = appIds.filter((_, index) => connections[index]?.state === "connected");
    const names = await Promise.all(connected.map((appId) => loadToolNames(appId)));
    const liveTools = Object.fromEntries(connected.flatMap((appId, index) => (names[index] === undefined ? [] : [[appId, names[index]] as const])));

    return {
        row,
        liveTools,
        connections: Object.fromEntries(appIds.map((appId, index) => [appId, connections[index]])),
        permissions: Object.fromEntries(appIds.map((appId, index) => [appId, permissions[index]])),
        mine,
    };
};
