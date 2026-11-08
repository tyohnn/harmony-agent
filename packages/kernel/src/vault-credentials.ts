import { randomUUID } from "node:crypto";

import {
    cleanHosts,
    credentialIssues,
    credentialName,
    credentialView,
    type CredentialDraft,
    type CredentialIssue,
    type NewVaultCredential,
    type VaultCredentialView,
} from "@os-playground/agents";

import { openVault } from "./app-auth/credentials";
import type { KernelConfig } from "./config";
import { seal } from "./vault";
import { ok, refused, vaultPerson, type VaultOutcome } from "./vaults";

/**
 * 금고 안의 자격 증명(2026-11-08). 값을 받은 자리에서 봉인해 장부에 두고, 밖으로는 값이 없는 모양(`VaultCredentialView`)만 낸다.
 *
 * ⚠ **값은 쓰기만 한다.** 봉인은 앱 OAuth 토큰과 같은 열쇠(`KERNEL_VAULT_KEY`)와 같은 함수(`seal`)이고, 문맥(AAD)에 조직 · 금고 · 자격 증명
 *    번호를 묶어 다른 줄로 옮겨 적은 글은 풀리지 않는다. 풀어 쓰는 길(세션에 싣기)은 아직 없다 — 그 길이 서면 이 파일에 `unseal` 을 더한다.
 * ⚠ **MCP OAuth 는 「연결 전」으로 둔다.** 앱 OAuth 흐름(`app-auth/connect.ts`)은 설치한 앱의 번호와 매니페스트에 묶여 있어서, 금고의 서버
 *    주소만으로는 그대로 쓰지 못한다(`docs/decisions/2026-11-08-자격-증명-금고.md`).
 * ⚠ 검사에 걸리면 만들지 않고 고칠 곳(`issues`)을 돌려준다. 값이 든 초안은 이 파일 안에서만 다루고 로그 · 오류 · 답에 싣지 않는다.
 */
export const sealContextOf = (tenantId: string, vaultId: string, credentialId: string): string => `os-playground/vault-credential/${tenantId}/${vaultId}/${credentialId}/value`;

export type CredentialWrite =
    | { readonly kind: "saved"; readonly credential: VaultCredentialView }
    | { readonly kind: "invalid"; readonly issues: ReadonlyArray<CredentialIssue> }
    | { readonly kind: "refused"; readonly reason: string; readonly status: 403 | 404 | 409 | 503 };

const secretOf = (draft: CredentialDraft): string | undefined => (draft.type === "bearer" ? draft.token : draft.type === "env_var" ? draft.value : undefined);

/** 초안을 장부에 넣을 줄로. 값은 여기서 봉인한다 */
const toNew = (draft: CredentialDraft, vaultId: string, id: string, sealed: string | undefined, now: string): NewVaultCredential =>
{
    const base = { id, name: credentialName(draft), now };

    if (draft.type === "mcp_oauth")
    {
        return { ...base, type: "mcp_oauth", serverUrl: draft.serverUrl.trim(), connection: "not_connected" };
    }

    if (draft.type === "bearer")
    {
        return { ...base, type: "bearer", serverUrl: draft.serverUrl.trim(), ...(sealed === undefined ? {} : { sealed }) };
    }

    return {
        ...base,
        type: "env_var",
        envName: draft.envName,
        ...(sealed === undefined ? {} : { sealed }),
        networking: draft.networking.type === "limited" ? { type: "limited", allowedHosts: cleanHosts(draft.networking.allowedHosts) } : { type: "unrestricted" },
        injection: { ...draft.injection },
        acknowledged: draft.acknowledged,
    };
};

export const addCredential = async (vaultId: string, draft: CredentialDraft, config: KernelConfig, now: Date = new Date()): Promise<CredentialWrite> =>
{
    if (vaultPerson(config) === undefined)
    {
        return { kind: "refused", reason: "사람이 로그인해야 자격 증명을 넣을 수 있어요.", status: 403 };
    }

    const issues = credentialIssues(draft);

    if (issues.length > 0)
    {
        return { kind: "invalid", issues };
    }

    const plain = secretOf(draft);
    const vault = openVault(config);

    if (plain !== undefined && !vault.ok)
    {
        return { kind: "refused", reason: "금고의 열쇠가 없어서 값을 둘 수 없어요. 운영자에게 알려 주세요.", status: 503 };
    }

    const id = randomUUID();
    const sealed = plain === undefined || !vault.ok ? undefined : seal(vault.key, plain, sealContextOf(config.tenantId, vaultId, id));
    const made = await config.store.createVaultCredential(config.tenantId, vaultId, toNew(draft, vaultId, id, sealed, now.toISOString()));

    if (made === undefined)
    {
        return { kind: "refused", reason: "금고가 없어요.", status: 404 };
    }

    return made === "archived" ? { kind: "refused", reason: "보관한 금고에는 자격 증명을 넣을 수 없어요.", status: 409 } : { kind: "saved", credential: credentialView(made) };
};

/** 금고의 자격 증명. 만든 차례이고 값이 없는 모양이다 */
export const listCredentials = async (vaultId: string, config: KernelConfig): Promise<ReadonlyArray<VaultCredentialView>> =>
    (await config.store.listVaultCredentials(config.tenantId, vaultId)).map(credentialView);

export const archiveCredential = async (vaultId: string, id: string, config: KernelConfig, now: Date = new Date()): Promise<VaultOutcome<VaultCredentialView>> =>
{
    if (vaultPerson(config) === undefined)
    {
        return refused("사람이 로그인해야 자격 증명을 보관할 수 있어요.", 403);
    }

    const archived = await config.store.archiveVaultCredential(config.tenantId, vaultId, id, now.toISOString());

    return archived === undefined ? refused("자격 증명이 없어요.", 404) : ok(credentialView(archived));
};

export const deleteCredential = async (vaultId: string, id: string, config: KernelConfig): Promise<VaultOutcome<true>> =>
{
    if (vaultPerson(config) === undefined)
    {
        return refused("사람이 로그인해야 자격 증명을 지울 수 있어요.", 403);
    }

    return (await config.store.deleteVaultCredential(config.tenantId, vaultId, id)) ? ok(true) : refused("자격 증명이 없어요.", 404);
};
