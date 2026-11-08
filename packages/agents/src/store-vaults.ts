import type { VaultConnectionState, CredentialNetworking, CredentialType, Injection, StoredVaultCredential, Vault } from "./vault";

/** 금고를 만들 때 받는 칸 */
export interface NewVault
{
    readonly id: string;
    readonly name: string;
    readonly createdBy?: string;
    readonly now: string;
}

/** 자격 증명을 만들 때 받는 칸. 값은 이미 봉인해 `sealed` 로 온다 */
export interface NewVaultCredential
{
    readonly id: string;
    readonly name: string;
    readonly type: CredentialType;
    readonly serverUrl?: string;
    readonly envName?: string;
    readonly sealed?: string;
    readonly connection?: VaultConnectionState;
    readonly networking?: CredentialNetworking;
    readonly injection?: Injection;
    readonly acknowledged?: boolean;
    readonly now: string;
}

/** 자격 증명의 고칠 칸. 받은 칸만 바꾼다 */
export interface VaultCredentialPatch
{
    readonly name?: string;
    readonly sealed?: string;
    readonly connection?: VaultConnectionState;
    readonly lastUsedAt?: string;
}

/**
 * 장부의 포트 가운데 자격 증명 금고(2026-11-08). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 봉인한 글(`sealed`)은 장부가 풀지 않고 받은 그대로 적고 돌려준다. 봉인과 풀기는 커널의 몫이다.
 * ⚠ 보관한 금고는 읽기만 한다: 이름 바꾸기 · 자격 증명 더하기는 `archived` 다. 금고를 지우면 그 자격 증명도 함께 지운다.
 */
export interface VaultStore
{
    createVault(tenantId: string, vault: NewVault): Promise<Vault>;
    getVault(tenantId: string, id: string): Promise<Vault | undefined>;
    /** 만든 차례로 준다. 보관한 금고도 든다 */
    listVaults(tenantId: string): Promise<ReadonlyArray<Vault>>;
    renameVault(tenantId: string, id: string, name: string, now: string): Promise<Vault | "archived" | undefined>;
    /** 보관한다. 이미 보관했으면 처음 보관한 때를 둔다 */
    archiveVault(tenantId: string, id: string, now: string): Promise<Vault | undefined>;
    /** 지운다. 자격 증명도 함께 지운다 */
    deleteVault(tenantId: string, id: string): Promise<boolean>;

    /** 금고에 자격 증명을 더한다. 금고가 없으면 `undefined`, 보관했으면 `archived` 다 */
    createVaultCredential(tenantId: string, vaultId: string, credential: NewVaultCredential): Promise<StoredVaultCredential | "archived" | undefined>;
    getVaultCredential(tenantId: string, vaultId: string, id: string): Promise<StoredVaultCredential | undefined>;
    /** 만든 차례로 준다. 보관한 줄도 든다 */
    listVaultCredentials(tenantId: string, vaultId: string): Promise<ReadonlyArray<StoredVaultCredential>>;
    /** 받은 칸만 바꾸고 고친 때를 적는다. 보관한 금고나 보관한 줄은 `archived` 다 */
    updateVaultCredential(tenantId: string, vaultId: string, id: string, patch: VaultCredentialPatch, now: string): Promise<StoredVaultCredential | "archived" | undefined>;
    archiveVaultCredential(tenantId: string, vaultId: string, id: string, now: string): Promise<StoredVaultCredential | undefined>;
    deleteVaultCredential(tenantId: string, vaultId: string, id: string): Promise<boolean>;
}
