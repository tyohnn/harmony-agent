import type { AppInstallation, InstallationSource, StoredManifest } from "@os-playground/apps";
import type { Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 사람이 추가한 앱(`os.person_app`, 2026-11-18). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다. 줄은 (조직, 사람, 앱 번호)마다 하나다.
 * ⚠ 매니페스트는 jsonb 로 받은 그대로 둔다. 다시 추가하면 처음 추가한 때(installed_at)는 두고 매니페스트와 고친 때만 바꾼다.
 * ⚠ 옛 표 `os.app_installation` 은 조직 앱의 등록 줄만 읽고 쓴다(`postgres-org-skills.ts`). 조직이 설치하던 옛 줄은 읽지 않고, 지우는 일은 다음 마이그레이션이다.
 */
interface PersonAppRow
{
    tenant_id: string;
    user_id: string;
    app_id: string;
    manifest: StoredManifest;
    source: InstallationSource | null;
    installed_at: Date;
    updated_at: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toInstallation = (row: PersonAppRow): AppInstallation => ({
    tenantId: row.tenant_id,
    userId: row.user_id,
    manifest: row.manifest,
    ...(row.source === null ? {} : { source: row.source }),
    installedAt: iso(row.installed_at),
    updatedAt: iso(row.updated_at),
});

type InstallationMethods = "saveAppInstallation" | "getAppInstallation" | "listAppInstallations" | "deleteAppInstallation" | "listAppInstallers";

export const postgresAppInstallations = ({ rows }: Database): Pick<Store, InstallationMethods> => ({
    saveAppInstallation: async (tenantId, userId, installation) =>
    {
        if (!UUID.test(userId))
        {
            return undefined;
        }

        // ⚠ 그 조직의 사람(뺀 사람은 빼고)에게만 적는다. 외래 키는 뺀 사람의 행도 받으므로 조건으로 거른다
        const [row] = await rows<PersonAppRow>(
            `insert into os.person_app (tenant_id, user_id, app_id, manifest, source, installed_at, updated_at)
             select $1, $2, $3, $4, $5, $6, $6
             where exists (select 1 from os.member where tenant_id = $1 and user_id = $2 and removed_at is null)
             on conflict (tenant_id, user_id, app_id) do update set manifest = excluded.manifest, source = excluded.source, updated_at = excluded.updated_at
             returning *`,
            [tenantId, userId, installation.manifest.id, JSON.stringify(installation.manifest), installation.source === undefined ? null : JSON.stringify(installation.source), installation.now],
        );

        return row === undefined ? undefined : toInstallation(row);
    },
    getAppInstallation: async (tenantId, userId, appId) =>
    {
        if (!UUID.test(userId))
        {
            return undefined;
        }

        const [row] = await rows<PersonAppRow>("select * from os.person_app where tenant_id = $1 and user_id = $2 and app_id = $3", [tenantId, userId, appId]);

        return row === undefined ? undefined : toInstallation(row);
    },
    // ⚠ 메모리 DB 와 같은 차례가 되게 같은 때의 앱 번호는 바이트 차례(C)로 세운다
    listAppInstallations: async (tenantId, userId) =>
        !UUID.test(userId)
            ? []
            : (await rows<PersonAppRow>("select * from os.person_app where tenant_id = $1 and user_id = $2 order by installed_at, app_id collate \"C\"", [tenantId, userId])).map(toInstallation),
    deleteAppInstallation: async (tenantId, userId, appId) =>
        UUID.test(userId) && (await rows<{ app_id: string }>("delete from os.person_app where tenant_id = $1 and user_id = $2 and app_id = $3 returning app_id", [tenantId, userId, appId])).length > 0,
    listAppInstallers: async (tenantId, appId) =>
        (await rows<PersonAppRow>("select * from os.person_app where tenant_id = $1 and app_id = $2 order by installed_at, app_id collate \"C\", user_id::text collate \"C\"", [tenantId, appId])).map(toInstallation),
});
