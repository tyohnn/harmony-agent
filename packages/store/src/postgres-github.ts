import type { GithubAccountType, GithubInstallation, GithubInstallationStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 깃허브 앱 설치(`os.github_installation`, `20261109007000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 설치 번호는 bigint 라 pg 가 문자열로 돌려준다. 읽을 때 수로 바꾼다(깃허브의 번호는 안전한 정수 안이다).
 * ⚠ 같은 번호가 다른 조직에 붙어 있으면 적지 않는다. 먼저 찾고, 그 사이에 남이 적어 유일 제약에 걸려도(23505) `taken` 이다.
 * ⚠ 붙인 사람의 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 적기 전에 걸러 붙인 사람 없이 적는다.
 */
interface InstallationRow
{
    tenant_id: string;
    installation_id: string;
    account: string;
    account_type: GithubAccountType;
    installed_by: string | null;
    installed_at: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toInstallation = (row: InstallationRow): GithubInstallation => ({
    tenantId: row.tenant_id,
    installationId: Number(row.installation_id),
    account: row.account,
    accountType: row.account_type,
    ...(row.installed_by === null ? {} : { installedBy: row.installed_by }),
    installedAt: iso(row.installed_at),
});

const uniqueViolation = (error: unknown): boolean => typeof error === "object" && error !== null && "code" in error && error.code === "23505";

export const postgresGithubInstallations = ({ rows }: Database): GithubInstallationStore => ({
    getGithubInstallation: async (tenantId) =>
    {
        const [row] = await rows<InstallationRow>("select * from os.github_installation where tenant_id = $1", [tenantId]);

        return row === undefined ? undefined : toInstallation(row);
    },
    saveGithubInstallation: async (installation) =>
    {
        const [holder] = await rows<{ tenant_id: string }>("select tenant_id from os.github_installation where installation_id = $1", [installation.installationId]);

        if (holder !== undefined && holder.tenant_id !== installation.tenantId)
        {
            return "taken";
        }

        const person = installation.installedBy !== undefined && UUID.test(installation.installedBy) ? installation.installedBy : null;

        try
        {
            const [row] = await rows<InstallationRow>(
                `insert into os.github_installation (tenant_id, installation_id, account, account_type, installed_by, installed_at)
                 values ($1, $2, $3, $4, $5, $6)
                 on conflict (tenant_id) do update set installation_id = excluded.installation_id, account = excluded.account, account_type = excluded.account_type,
                     installed_by = excluded.installed_by, installed_at = excluded.installed_at
                 returning *`,
                [installation.tenantId, installation.installationId, installation.account, installation.accountType, person, installation.installedAt],
            );

            return row === undefined ? "taken" : toInstallation(row);
        }
        catch (error)
        {
            if (uniqueViolation(error))
            {
                return "taken";
            }

            throw error;
        }
    },
    clearGithubInstallation: async (tenantId) =>
        (await rows<{ tenant_id: string }>("delete from os.github_installation where tenant_id = $1 returning tenant_id", [tenantId])).length > 0,
    tenantOfGithubInstallation: async (installationId) =>
        (await rows<{ tenant_id: string }>("select tenant_id from os.github_installation where installation_id = $1", [installationId]))[0]?.tenant_id,
});
