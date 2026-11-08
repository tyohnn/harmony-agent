import type { LedgerState } from "./ledger";
import { ofTenant } from "./ledger";
import type { Store } from "./store";
import type { NewVaultCredential } from "./store-vaults";
import type { StoredVaultCredential, Vault } from "./vault";

export type VaultLedger = Pick<
    Store,
    "createVault" | "getVault" | "listVaults" | "renameVault" | "archiveVault" | "deleteVault"
    | "createVaultCredential" | "getVaultCredential" | "listVaultCredentials" | "updateVaultCredential" | "archiveVaultCredential" | "deleteVaultCredential"
>;

/**
 * 메모리 장부의 자격 증명 금고. 표는 둘이다(`vaults` · `vaultCredentials`).
 *
 * ⚠ 자격 증명의 열쇠는 번호 하나다. 금고 번호가 맞지 않으면(다른 금고의 줄) 없는 것으로 답한다.
 */
const byCreation = <T extends { readonly createdAt: string; readonly id: string }>(left: T, right: T): number =>
    left.createdAt.localeCompare(right.createdAt) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

export const memoryVaults = (state: LedgerState, save: () => void): VaultLedger =>
{
    const credentialOf = (tenantId: string, vaultId: string, id: string): StoredVaultCredential | undefined =>
    {
        const found = ofTenant(state.vaultCredentials, tenantId, id);

        return found !== undefined && found.vaultId === vaultId ? found : undefined;
    };

    const putVault = (record: Vault): Vault =>
    {
        state.vaults[record.id] = record;
        save();

        return structuredClone(record);
    };

    const putCredential = (record: StoredVaultCredential): StoredVaultCredential =>
    {
        state.vaultCredentials[record.id] = record;
        save();

        return structuredClone(record);
    };

    return {
        createVault: async (tenantId, vault) => putVault({
            id: vault.id,
            tenantId,
            name: vault.name,
            ...(vault.createdBy === undefined ? {} : { createdBy: vault.createdBy }),
            createdAt: vault.now,
            updatedAt: vault.now,
        }),
        getVault: async (tenantId, id) =>
        {
            const found = ofTenant(state.vaults, tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        listVaults: async (tenantId) => Object.values(state.vaults).filter((row) => row.tenantId === tenantId).sort(byCreation).map((row) => structuredClone(row)),
        renameVault: async (tenantId, id, name, now) =>
        {
            const found = ofTenant(state.vaults, tenantId, id);

            if (found === undefined || found.archivedAt !== undefined)
            {
                return found === undefined ? undefined : "archived";
            }

            return putVault({ ...found, name, updatedAt: now });
        },
        archiveVault: async (tenantId, id, now) =>
        {
            const found = ofTenant(state.vaults, tenantId, id);

            if (found === undefined)
            {
                return undefined;
            }

            return found.archivedAt === undefined ? putVault({ ...found, archivedAt: now, updatedAt: now }) : structuredClone(found);
        },
        deleteVault: async (tenantId, id) =>
        {
            if (ofTenant(state.vaults, tenantId, id) === undefined)
            {
                return false;
            }

            for (const credential of Object.values(state.vaultCredentials))
            {
                if (credential.vaultId === id)
                {
                    delete state.vaultCredentials[credential.id];
                }
            }

            delete state.vaults[id];
            save();

            return true;
        },

        createVaultCredential: async (tenantId, vaultId, credential: NewVaultCredential) =>
        {
            const vault = ofTenant(state.vaults, tenantId, vaultId);

            if (vault === undefined || vault.archivedAt !== undefined)
            {
                return vault === undefined ? undefined : "archived";
            }

            return putCredential({
                id: credential.id,
                tenantId,
                vaultId,
                name: credential.name,
                type: credential.type,
                ...(credential.serverUrl === undefined ? {} : { serverUrl: credential.serverUrl }),
                ...(credential.envName === undefined ? {} : { envName: credential.envName }),
                ...(credential.sealed === undefined ? {} : { sealed: credential.sealed }),
                ...(credential.connection === undefined ? {} : { connection: credential.connection }),
                ...(credential.networking === undefined ? {} : { networking: structuredClone(credential.networking) }),
                ...(credential.injection === undefined ? {} : { injection: { ...credential.injection } }),
                ...(credential.acknowledged === undefined ? {} : { acknowledged: credential.acknowledged }),
                createdAt: credential.now,
                updatedAt: credential.now,
            });
        },
        getVaultCredential: async (tenantId, vaultId, id) =>
        {
            const found = credentialOf(tenantId, vaultId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        listVaultCredentials: async (tenantId, vaultId) =>
            Object.values(state.vaultCredentials).filter((row) => row.tenantId === tenantId && row.vaultId === vaultId).sort(byCreation).map((row) => structuredClone(row)),
        updateVaultCredential: async (tenantId, vaultId, id, patch, now) =>
        {
            const found = credentialOf(tenantId, vaultId, id);
            const vault = ofTenant(state.vaults, tenantId, vaultId);

            if (found === undefined || vault === undefined)
            {
                return undefined;
            }

            if (found.archivedAt !== undefined || vault.archivedAt !== undefined)
            {
                return "archived";
            }

            return putCredential({
                ...found,
                ...(patch.name === undefined ? {} : { name: patch.name }),
                ...(patch.sealed === undefined ? {} : { sealed: patch.sealed }),
                ...(patch.connection === undefined ? {} : { connection: patch.connection }),
                ...(patch.lastUsedAt === undefined ? {} : { lastUsedAt: patch.lastUsedAt }),
                updatedAt: now,
            });
        },
        archiveVaultCredential: async (tenantId, vaultId, id, now) =>
        {
            const found = credentialOf(tenantId, vaultId, id);

            if (found === undefined)
            {
                return undefined;
            }

            return found.archivedAt === undefined ? putCredential({ ...found, archivedAt: now, updatedAt: now }) : structuredClone(found);
        },
        deleteVaultCredential: async (tenantId, vaultId, id) =>
        {
            if (credentialOf(tenantId, vaultId, id) === undefined)
            {
                return false;
            }

            delete state.vaultCredentials[id];
            save();

            return true;
        },
    };
};
