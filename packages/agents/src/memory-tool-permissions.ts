import type { ToolPermission } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import type { ToolPermissionStore } from "./store-tool-permissions";

/**
 * 메모리 장부의 커넥터 도구 권한. 열쇠는 `<테넌트>/<앱>/<도구>` 라 Postgres 의 기본 키 `(tenant_id, app_id, tool)` 과 같은 규칙이다.
 */
const keyOf = (tenantId: string, appId: string, tool: string): string => `${tenantId}/${appId}/${tool}`;

const ordered = (rows: ReadonlyArray<ToolPermission>): ReadonlyArray<ToolPermission> =>
    [...rows].sort((a, b) => a.appId.localeCompare(b.appId) || a.tool.localeCompare(b.tool)).map((row) => ({ ...row }));

export const memoryToolPermissions = (state: LedgerState, save: () => void): ToolPermissionStore =>
{
    const ofApp = (tenantId: string, appId: string): ReadonlyArray<ToolPermission> =>
        ordered(Object.values(state.toolPermissions).filter((row) => row.tenantId === tenantId && row.appId === appId));

    return {
        listToolPermissions: async (tenantId, appId) => ofApp(tenantId, appId),
        listTenantToolPermissions: async (tenantId) => ordered(Object.values(state.toolPermissions).filter((row) => row.tenantId === tenantId)),
        changeToolPermissions: async (tenantId, appId, changes, now, by) =>
        {
            for (const change of changes)
            {
                const id = keyOf(tenantId, appId, change.tool);

                if (change.policy === undefined)
                {
                    delete state.toolPermissions[id];
                }
                else
                {
                    state.toolPermissions[id] = { tenantId, appId, tool: change.tool, policy: change.policy, ...(by === undefined ? {} : { updatedBy: by }), updatedAt: now };
                }
            }

            save();

            return ofApp(tenantId, appId);
        },
        deleteToolPermissions: async (tenantId, appId) =>
        {
            const rows = ofApp(tenantId, appId);

            for (const row of rows)
            {
                delete state.toolPermissions[keyOf(tenantId, appId, row.tool)];
            }

            if (rows.length > 0)
            {
                save();
            }

            return rows.length;
        },
    };
};
