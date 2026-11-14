import type { LinkPreference } from "@os-playground/apps";
import type { LinkPreferenceStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 드라이브 링크 「항상 이 앱으로 열기」(`os.link_preference`, `20261106001100`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 그 조직에서 빠지지 않은 사람만 적는다(`removed_at is null`). 외래 키는 뺀 사람의 행도 가리킬 수 있어서 질의가 한 번 더 건다.
 * ⚠ 사람의 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 */
interface PreferenceRow
{
    tenant_id: string;
    user_id: string;
    key: string;
    app_id: string;
    created_at: Date;
    updated_at: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toPreference = (row: PreferenceRow): LinkPreference => ({
    tenantId: row.tenant_id,
    userId: row.user_id,
    key: row.key,
    appId: row.app_id,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

export const postgresLinkPreferences = ({ rows }: Database): LinkPreferenceStore => ({
    saveLinkPreference: async (tenantId, preference) =>
    {
        if (!UUID.test(preference.userId))
        {
            return undefined;
        }

        const [row] = await rows<PreferenceRow>(
            `insert into os.link_preference (tenant_id, user_id, key, app_id, created_at, updated_at)
             select $1, $2, $3, $4, $5, $5
             where exists (select 1 from os.member where tenant_id = $1 and user_id = $2 and removed_at is null)
             on conflict (tenant_id, user_id, key) do update set app_id = excluded.app_id, updated_at = excluded.updated_at
             returning *`,
            [tenantId, preference.userId, preference.key, preference.appId, preference.now],
        );

        return row === undefined ? undefined : toPreference(row);
    },
    getLinkPreference: async (tenantId, userId, key) =>
    {
        if (!UUID.test(userId))
        {
            return undefined;
        }

        const [row] = await rows<PreferenceRow>("select * from os.link_preference where tenant_id = $1 and user_id = $2 and key = $3", [tenantId, userId, key]);

        return row === undefined ? undefined : toPreference(row);
    },
    listLinkPreferences: async (tenantId, userId) =>
        UUID.test(userId)
            ? (await rows<PreferenceRow>("select * from os.link_preference where tenant_id = $1 and user_id = $2 order by created_at, key", [tenantId, userId])).map(toPreference)
            : [],
    deleteLinkPreference: async (tenantId, userId, key) =>
        UUID.test(userId) && (await rows<{ key: string }>("delete from os.link_preference where tenant_id = $1 and user_id = $2 and key = $3 returning key", [tenantId, userId, key])).length > 0,
});
