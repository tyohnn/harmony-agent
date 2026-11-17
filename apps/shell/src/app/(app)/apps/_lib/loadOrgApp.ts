import { Schema } from "effect";

import { GET as orgAppGet } from "@/app/api/org-apps/[id]/route";
import { GET as orgAppsGet } from "@/app/api/org-apps/route";
import type { ConnectionInfo } from "@/components/apps/connection";
import type { ConnectionRow } from "@/components/apps/connectionRows";
import { OrgAppDetail, OrgAppView } from "@/lib/orgAppsApi";
import { paths } from "@/lib/paths";
import type { StoreConnectorRow } from "@/lib/store";

import { readRoute } from "../../_lib/route";

import { loadConnection } from "./loadApps";
import { loadStoreConnectors } from "./loadConnectors";
import { loadMyConnections } from "./loadInstalled";

/**
 * 조직 앱(2026-11-16)의 화면이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 앱 하나는 앱과 든 스킬을 먼저 읽고, 커넥터를 이었으면 그 연결을, 이을 수 있거나 이었으면 스토어의 커넥터(고를 줄과 이은 커넥터의 이름)를 함께 읽는다.
 */
export const loadOrgApps = async (): Promise<ReadonlyArray<OrgAppView> | undefined> =>
{
    const sent = await readRoute(Schema.Array(OrgAppView), orgAppsGet, paths.orgAppsApi(), { params: {} });

    return sent.ok ? sent.value : undefined;
};

export type OrgAppPage =
    | {
        readonly kind: "found";
        readonly detail: OrgAppDetail;
        /** 커넥터를 이었으면 조직 전체 연결. 읽지 못했으면 `undefined` 다 */
        readonly connection: ConnectionInfo | undefined;
        /** 스토어의 커넥터. 이을 수 없고 잇지도 않았으면 읽지 않아 `undefined` 다 */
        readonly connectors: ReadonlyArray<StoreConnectorRow> | undefined;
        /** 커넥터를 이었으면 내 연결과 에이전트 계정(2026-11-17) */
        readonly mine: ConnectionRow | undefined;
    }
    | { readonly kind: "missing" }
    | { readonly kind: "failed" };

const NONE: Readonly<Record<string, ConnectionRow>> = {};

export const loadOrgApp = async (id: string): Promise<OrgAppPage> =>
{
    const sent = await readRoute(OrgAppDetail, orgAppGet, paths.orgAppApi(id), { params: { id } });

    if (!sent.ok)
    {
        return sent.status === 404 ? { kind: "missing" } : { kind: "failed" };
    }

    const detail = sent.value;
    const [connection, connectors, mine] = await Promise.all([
        detail.connected ? loadConnection(id) : undefined,
        detail.canAttach || detail.connectorId !== undefined ? loadStoreConnectors() : undefined,
        detail.connected ? loadMyConnections() : NONE,
    ]);

    return { kind: "found", detail, connection, connectors, mine: mine[id] };
};
