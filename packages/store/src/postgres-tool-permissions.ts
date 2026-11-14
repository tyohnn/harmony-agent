import type { ToolPermissionStore } from "@os-playground/agents";
import type { ToolPermission, ToolPolicy } from "@os-playground/apps";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 커넥터 도구 권한(`os.app_tool_permission`, `20261108005000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 정책 값은 마이그레이션의 검사 제약(`app_tool_permission_policy_check`)과 코드의 `TOOL_POLICIES` 가 짝이다.
 * ⚠ 고친 사람의 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 적기 전에 걸러 고친 사람 없이 적는다.
 */
interface PermissionRow
{
    tenant_id: string;
    app_id: string;
    tool: string;
    policy: ToolPolicy;
    updated_by: string | null;
    updated_at: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toPermission = (row: PermissionRow): ToolPermission => ({
    tenantId: row.tenant_id,
    appId: row.app_id,
    tool: row.tool,
    policy: row.policy,
    ...(row.updated_by === null ? {} : { updatedBy: row.updated_by }),
    updatedAt: iso(row.updated_at),
});

export const postgresToolPermissions = ({ rows, transaction }: Database): ToolPermissionStore =>
{
    const ofApp = async (tenantId: string, appId: string): Promise<ReadonlyArray<ToolPermission>> =>
        (await rows<PermissionRow>("select * from os.app_tool_permission where tenant_id = $1 and app_id = $2 order by tool", [tenantId, appId])).map(toPermission);

    return {
        listToolPermissions: ofApp,
        listTenantToolPermissions: async (tenantId) =>
            (await rows<PermissionRow>("select * from os.app_tool_permission where tenant_id = $1 order by app_id, tool", [tenantId])).map(toPermission),
        changeToolPermissions: async (tenantId, appId, changes, now, by) =>
        {
            const person = by !== undefined && UUID.test(by) ? by : null;

            await transaction(async (client) =>
            {
                for (const change of changes)
                {
                    if (change.policy === undefined)
                    {
                        await client.query("delete from os.app_tool_permission where tenant_id = $1 and app_id = $2 and tool = $3", [tenantId, appId, change.tool]);
                    }
                    else
                    {
                        await client.query(
                            `insert into os.app_tool_permission (tenant_id, app_id, tool, policy, updated_by, updated_at)
                             values ($1, $2, $3, $4, $5, $6)
                             on conflict (tenant_id, app_id, tool) do update set policy = excluded.policy, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
                            [tenantId, appId, change.tool, change.policy, person, now],
                        );
                    }
                }
            });

            return ofApp(tenantId, appId);
        },
        deleteToolPermissions: async (tenantId, appId) =>
            (await rows<{ tool: string }>("delete from os.app_tool_permission where tenant_id = $1 and app_id = $2 returning tool", [tenantId, appId])).length,
    };
};
