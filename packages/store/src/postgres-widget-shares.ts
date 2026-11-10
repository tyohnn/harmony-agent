import type { WidgetSnapshot } from "@os-playground/apps";
import type { WidgetShare, WidgetShareStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 화면 공유(`os.widget_share`, `20261110001000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기와 커널이 정한다.
 * ⚠ 세션에 외래 키가 없어서 두기 전에 그 조직의 세션인지 묻는다. 세션을 지워도 공유는 남는다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다. 복사본의 모양이 틀린 행은 돌려주지 않는다.
 */
interface ShareRow
{
    id: string;
    session_id: string;
    tool_use_id: string;
    created_by: string;
    created_at: Date;
    updated_at: Date;
    snapshot: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const uuids = (...values: ReadonlyArray<string>): boolean => values.every((value) => UUID.test(value));

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 장부의 jsonb 가 복사본의 모양인지. 둘 때 도메인이 지은 값만 넣으므로 뼈대만 본다 */
const isSnapshot = (value: unknown): value is WidgetSnapshot =>
    isRecord(value) && typeof value.appId === "string" && typeof value.appName === "string" && typeof value.tool === "string" && typeof value.resourceUri === "string"
    && (value.flavor === "mcp-app" || value.flavor === "openai") && isRecord(value.input) && isRecord(value.resource) && typeof value.resource.html === "string";

const toShare = (row: ShareRow): WidgetShare | undefined =>
    isSnapshot(row.snapshot)
        ? { id: row.id, sessionId: row.session_id, toolUseId: row.tool_use_id, createdBy: row.created_by, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), snapshot: row.snapshot }
        : undefined;

export const postgresWidgetShares = ({ rows }: Database): WidgetShareStore => ({
    saveWidgetShare: async (tenantId, input) =>
    {
        if (!uuids(input.id, input.sessionId, input.createdBy))
        {
            return undefined;
        }

        const [saved] = await rows<ShareRow>(
            `insert into os.widget_share (id, tenant_id, session_id, tool_use_id, app_id, created_by, created_at, updated_at, snapshot)
             select $1, $2, $3, $4, $5, $6, $7, $7, $8
             where exists (select 1 from os.session where id = $3 and tenant_id = $2)
             on conflict (tenant_id, session_id, tool_use_id, created_by) do update set snapshot = excluded.snapshot, updated_at = excluded.updated_at, app_id = excluded.app_id
             returning *`,
            [input.id, tenantId, input.sessionId, input.toolUseId, input.snapshot.appId, input.createdBy, input.now, JSON.stringify(input.snapshot)],
        );

        return saved === undefined ? undefined : toShare(saved);
    },
    getWidgetShare: async (tenantId, shareId) =>
    {
        if (!uuids(shareId))
        {
            return undefined;
        }

        const [found] = await rows<ShareRow>("select * from os.widget_share where tenant_id = $1 and id = $2", [tenantId, shareId]);

        return found === undefined ? undefined : toShare(found);
    },
    findWidgetShare: async (tenantId, key) =>
    {
        if (!uuids(key.sessionId, key.createdBy))
        {
            return undefined;
        }

        const [found] = await rows<ShareRow>(
            "select * from os.widget_share where tenant_id = $1 and session_id = $2 and tool_use_id = $3 and created_by = $4",
            [tenantId, key.sessionId, key.toolUseId, key.createdBy],
        );

        return found === undefined ? undefined : toShare(found);
    },
    deleteWidgetShare: async (tenantId, shareId) =>
    {
        if (!uuids(shareId))
        {
            return false;
        }

        return (await rows<{ id: string }>("delete from os.widget_share where tenant_id = $1 and id = $2 returning id", [tenantId, shareId])).length > 0;
    },
});
