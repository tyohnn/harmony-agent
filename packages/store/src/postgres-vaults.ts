import type { VaultConnectionState, CredentialNetworking, CredentialType, Injection, Store, StoredVaultCredential, Vault } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 자격 증명 금고(2026-11-08). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 봉인한 글(sealed)은 풀지 않고 받은 그대로 적고 돌려준다.
 * ⚠ 금고를 지우면 외래 키(on delete cascade)가 자격 증명도 함께 지운다.
 */
interface VaultRow
{
    id: string;
    tenant_id: string;
    name: string;
    created_by: string | null;
    created_at: Date;
    updated_at: Date;
    archived_at: Date | null;
}

interface CredentialRow
{
    id: string;
    tenant_id: string;
    vault_id: string;
    name: string;
    type: CredentialType;
    server_url: string | null;
    env_name: string | null;
    sealed: string | null;
    connection: VaultConnectionState | null;
    networking: CredentialNetworking | null;
    injection: Injection | null;
    acknowledged: boolean | null;
    last_used_at: Date | null;
    created_at: Date;
    updated_at: Date;
    archived_at: Date | null;
}

const toVault = (row: VaultRow): Vault => ({
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    ...(row.created_by === null ? {} : { createdBy: row.created_by }),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.archived_at === null ? {} : { archivedAt: iso(row.archived_at) }),
});

const toCredential = (row: CredentialRow): StoredVaultCredential => ({
    id: row.id,
    tenantId: row.tenant_id,
    vaultId: row.vault_id,
    name: row.name,
    type: row.type,
    ...(row.server_url === null ? {} : { serverUrl: row.server_url }),
    ...(row.env_name === null ? {} : { envName: row.env_name }),
    ...(row.sealed === null ? {} : { sealed: row.sealed }),
    ...(row.connection === null ? {} : { connection: row.connection }),
    ...(row.networking === null ? {} : { networking: row.networking }),
    ...(row.injection === null ? {} : { injection: row.injection }),
    ...(row.acknowledged === null ? {} : { acknowledged: row.acknowledged }),
    ...(row.last_used_at === null ? {} : { lastUsedAt: iso(row.last_used_at) }),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.archived_at === null ? {} : { archivedAt: iso(row.archived_at) }),
});

type VaultMethods =
    | "createVault" | "getVault" | "listVaults" | "renameVault" | "archiveVault" | "deleteVault"
    | "createVaultCredential" | "getVaultCredential" | "listVaultCredentials" | "updateVaultCredential" | "archiveVaultCredential" | "deleteVaultCredential";

export const postgresVaults = ({ rows }: Database): Pick<Store, VaultMethods> =>
{
    const vaultOf = async (tenantId: string, id: string): Promise<Vault | undefined> =>
    {
        const [row] = await rows<VaultRow>("select * from os.vault where tenant_id = $1 and id = $2", [tenantId, id]);

        return row === undefined ? undefined : toVault(row);
    };

    return {
        createVault: async (tenantId, vault) =>
        {
            const [row] = await rows<VaultRow>(
                "insert into os.vault (id, tenant_id, name, created_by, created_at, updated_at) values ($1, $2, $3, $4, $5, $5) returning *",
                [vault.id, tenantId, vault.name, vault.createdBy ?? null, vault.now],
            );

            if (row === undefined)
            {
                throw new Error("금고를 만들지 못했어요");
            }

            return toVault(row);
        },
        getVault: vaultOf,
        listVaults: async (tenantId) => (await rows<VaultRow>("select * from os.vault where tenant_id = $1 order by created_at, id", [tenantId])).map(toVault),
        renameVault: async (tenantId, id, name, now) =>
        {
            const [row] = await rows<VaultRow>("update os.vault set name = $3, updated_at = $4 where tenant_id = $1 and id = $2 and archived_at is null returning *", [tenantId, id, name, now]);

            if (row !== undefined)
            {
                return toVault(row);
            }

            return (await vaultOf(tenantId, id)) === undefined ? undefined : "archived";
        },
        archiveVault: async (tenantId, id, now) =>
        {
            const [row] = await rows<VaultRow>(
                `update os.vault set archived_at = coalesce(archived_at, $3), updated_at = case when archived_at is null then $3 else updated_at end
                 where tenant_id = $1 and id = $2 returning *`,
                [tenantId, id, now],
            );

            return row === undefined ? undefined : toVault(row);
        },
        deleteVault: async (tenantId, id) => (await rows<{ id: string }>("delete from os.vault where tenant_id = $1 and id = $2 returning id", [tenantId, id])).length > 0,

        createVaultCredential: async (tenantId, vaultId, credential) =>
        {
            const [row] = await rows<CredentialRow>(
                `insert into os.vault_credential (id, tenant_id, vault_id, name, type, server_url, env_name, sealed, connection, networking, injection, acknowledged, created_at, updated_at)
                 select $1, tenant_id, id, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13 from os.vault where tenant_id = $2 and id = $3 and archived_at is null
                 returning *`,
                [
                    credential.id,
                    tenantId,
                    vaultId,
                    credential.name,
                    credential.type,
                    credential.serverUrl ?? null,
                    credential.envName ?? null,
                    credential.sealed ?? null,
                    credential.connection ?? null,
                    credential.networking === undefined ? null : JSON.stringify(credential.networking),
                    credential.injection === undefined ? null : JSON.stringify(credential.injection),
                    credential.acknowledged ?? null,
                    credential.now,
                ],
            );

            if (row !== undefined)
            {
                return toCredential(row);
            }

            return (await vaultOf(tenantId, vaultId)) === undefined ? undefined : "archived";
        },
        getVaultCredential: async (tenantId, vaultId, id) =>
        {
            const [row] = await rows<CredentialRow>("select * from os.vault_credential where tenant_id = $1 and vault_id = $2 and id = $3", [tenantId, vaultId, id]);

            return row === undefined ? undefined : toCredential(row);
        },
        listVaultCredentials: async (tenantId, vaultId) =>
            (await rows<CredentialRow>("select * from os.vault_credential where tenant_id = $1 and vault_id = $2 order by created_at, id", [tenantId, vaultId])).map(toCredential),
        updateVaultCredential: async (tenantId, vaultId, id, patch, now) =>
        {
            const [row] = await rows<CredentialRow>(
                `update os.vault_credential c set
                     name = coalesce($4, c.name), sealed = coalesce($5, c.sealed), connection = coalesce($6, c.connection),
                     last_used_at = coalesce($7, c.last_used_at), updated_at = $8
                 from os.vault v
                 where c.tenant_id = $1 and c.vault_id = $2 and c.id = $3 and c.archived_at is null
                   and v.id = c.vault_id and v.tenant_id = c.tenant_id and v.archived_at is null
                 returning c.*`,
                [tenantId, vaultId, id, patch.name ?? null, patch.sealed ?? null, patch.connection ?? null, patch.lastUsedAt ?? null, now],
            );

            if (row !== undefined)
            {
                return toCredential(row);
            }

            const [kept] = await rows<{ id: string }>("select id from os.vault_credential where tenant_id = $1 and vault_id = $2 and id = $3", [tenantId, vaultId, id]);

            return kept === undefined ? undefined : "archived";
        },
        archiveVaultCredential: async (tenantId, vaultId, id, now) =>
        {
            const [row] = await rows<CredentialRow>(
                `update os.vault_credential set archived_at = coalesce(archived_at, $4), updated_at = case when archived_at is null then $4 else updated_at end
                 where tenant_id = $1 and vault_id = $2 and id = $3 returning *`,
                [tenantId, vaultId, id, now],
            );

            return row === undefined ? undefined : toCredential(row);
        },
        deleteVaultCredential: async (tenantId, vaultId, id) =>
            (await rows<{ id: string }>("delete from os.vault_credential where tenant_id = $1 and vault_id = $2 and id = $3 returning id", [tenantId, vaultId, id])).length > 0,
    };
};
