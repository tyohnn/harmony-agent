import type { AppInstallation, InstallationSource, StoredManifest } from "@os-playground/apps";
import type { Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 설치한 앱. `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 매니페스트는 jsonb 로 받은 그대로 둔다. 다시 설치하면 처음 설치한 때(installed_at)는 두고 매니페스트와 고친 때만 바꾼다.
 */
interface InstallationRow
{
    tenant_id: string;
    app_id: string;
    manifest: StoredManifest;
    source: InstallationSource | null;
    installed_at: Date;
    updated_at: Date;
}

const toInstallation = (row: InstallationRow): AppInstallation => ({
    tenantId: row.tenant_id,
    manifest: row.manifest,
    ...(row.source === null ? {} : { source: row.source }),
    installedAt: iso(row.installed_at),
    updatedAt: iso(row.updated_at),
});

type InstallationMethods = "saveAppInstallation" | "getAppInstallation" | "listAppInstallations" | "deleteAppInstallation";

export const postgresAppInstallations = ({ rows }: Database): Pick<Store, InstallationMethods> => ({
    saveAppInstallation: async (tenantId, installation) =>
    {
        const [row] = await rows<InstallationRow>(
            `insert into os.app_installation (tenant_id, app_id, manifest, source, installed_at, updated_at)
             values ($1, $2, $3, $4, $5, $5)
             on conflict (tenant_id, app_id) do update set manifest = excluded.manifest, source = excluded.source, updated_at = excluded.updated_at
             returning *`,
            [tenantId, installation.manifest.id, JSON.stringify(installation.manifest), installation.source === undefined ? null : JSON.stringify(installation.source), installation.now],
        );

        if (row === undefined)
        {
            throw new Error("설치한 앱을 적지 못했어요.");
        }

        return toInstallation(row);
    },
    getAppInstallation: async (tenantId, appId) =>
    {
        const [row] = await rows<InstallationRow>("select * from os.app_installation where tenant_id = $1 and app_id = $2", [tenantId, appId]);

        return row === undefined ? undefined : toInstallation(row);
    },
    // ⚠ 메모리 DB 와 같은 차례가 되게 같은 때의 앱 번호는 바이트 차례(C)로 세운다
    listAppInstallations: async (tenantId) =>
        (await rows<InstallationRow>("select * from os.app_installation where tenant_id = $1 order by installed_at, app_id collate \"C\"", [tenantId])).map(toInstallation),
    deleteAppInstallation: async (tenantId, appId) =>
        // ⚠ 조직 앱은 지우지 않는다(2026-11-16). 스킬의 외래 키(`on delete restrict`)가 던지기 전에 조건으로 거른다
        (await rows<{ app_id: string }>("delete from os.app_installation where tenant_id = $1 and app_id = $2 and coalesce(source ->> 'kind', '') <> 'org' returning app_id", [tenantId, appId])).length > 0,
});
