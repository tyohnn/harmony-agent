import { randomUUID } from "node:crypto";

import { vaultNameIssue, VAULT_NAME_LIMIT, type Vault, type VaultChoice } from "@os-playground/agents";

import { personOf, type KernelConfig } from "./config";

/**
 * 자격 증명 금고(2026-11-08). 조직의 금고를 만들고 이름을 바꾸고 보관하고 지운다. 자격 증명은 `vault-credentials.ts` 가 맡는다.
 *
 * ⚠ 조직은 부른 쪽이 경계에서 넘긴 설정(`config.tenantId`)이다. 사람 없이 도는 길(시스템)은 금고를 만들지도 고치지도 못한다.
 * ⚠ **금고는 조직에 공유된다.** 그래서 만들고 이름을 바꾸고 보관하는 것은 조직의 사람이면 누구나 하고, **지우는 것은 만든 사람과 조직의
 *    소유자만** 한다. 지우면 안의 자격 증명도 함께 사라지고 되돌릴 수 없어서다.
 * ⚠ 보관한 금고는 읽기만 한다(이름 바꾸기 · 자격 증명 더하기가 막힌다). 보관해도 안의 줄은 지우지 않는다.
 */
export type VaultStatus = 400 | 403 | 404 | 409 | 503;

export type VaultOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string; readonly status: VaultStatus };

export const refused = (reason: string, status: VaultStatus): { readonly ok: false; readonly reason: string; readonly status: VaultStatus } => ({ ok: false, reason, status });

export const ok = <T>(value: T): { readonly ok: true; readonly value: T } => ({ ok: true, value });

/** 금고를 다루는 사람. 사람 없이 도는 길이면 `undefined` 다 */
export const vaultPerson = (config: KernelConfig): { readonly userId: string; readonly name: string } | undefined => personOf(config);

export interface VaultSummary
{
    readonly vault: Vault;
    /** 만든 사람의 이름. 모르면 없다 */
    readonly createdByName?: string;
    /** 보관하지 않은 자격 증명의 수 */
    readonly credentials: number;
}

const nameOf = async (vault: Vault, config: KernelConfig): Promise<string | undefined> =>
{
    if (vault.createdBy === undefined)
    {
        return undefined;
    }

    const members = await config.store.listMembers(config.tenantId);

    return members.find((member) => member.userId === vault.createdBy)?.name;
};

const summarize = async (vault: Vault, config: KernelConfig): Promise<VaultSummary> =>
{
    const [name, credentials] = await Promise.all([nameOf(vault, config), config.store.listVaultCredentials(config.tenantId, vault.id)]);

    return { vault, ...(name === undefined ? {} : { createdByName: name }), credentials: credentials.filter((credential) => credential.archivedAt === undefined).length };
};

/** 금고 목록. 만든 차례이고 보관한 금고도 든다 */
export const listVaults = async (config: KernelConfig): Promise<ReadonlyArray<VaultSummary>> =>
    Promise.all((await config.store.listVaults(config.tenantId)).map((vault) => summarize(vault, config)));

export const getVault = async (id: string, config: KernelConfig): Promise<VaultSummary | undefined> =>
{
    const vault = await config.store.getVault(config.tenantId, id);

    return vault === undefined ? undefined : summarize(vault, config);
};

const nameProblem = (name: string): string | undefined =>
{
    switch (vaultNameIssue(name))
    {
        case "empty":
            return "금고 이름을 적어 주세요.";
        case "too_long":
            return `금고 이름은 ${VAULT_NAME_LIMIT}자까지 적을 수 있어요.`;
        case undefined:
            return undefined;
    }
};

export const createVault = async (name: string, config: KernelConfig, now: Date = new Date()): Promise<VaultOutcome<Vault>> =>
{
    const person = vaultPerson(config);
    const problem = nameProblem(name);

    if (person === undefined)
    {
        return refused("사람이 로그인해야 금고를 만들 수 있어요.", 403);
    }

    if (problem !== undefined)
    {
        return refused(problem, 400);
    }

    return ok(await config.store.createVault(config.tenantId, { id: randomUUID(), name: name.trim(), createdBy: person.userId, now: now.toISOString() }));
};

export const renameVault = async (id: string, name: string, config: KernelConfig, now: Date = new Date()): Promise<VaultOutcome<Vault>> =>
{
    const problem = nameProblem(name);

    if (vaultPerson(config) === undefined)
    {
        return refused("사람이 로그인해야 금고를 고칠 수 있어요.", 403);
    }

    if (problem !== undefined)
    {
        return refused(problem, 400);
    }

    const renamed = await config.store.renameVault(config.tenantId, id, name.trim(), now.toISOString());

    if (renamed === undefined)
    {
        return refused("금고가 없어요.", 404);
    }

    return renamed === "archived" ? refused("보관한 금고는 고칠 수 없어요.", 409) : ok(renamed);
};

export const archiveVault = async (id: string, config: KernelConfig, now: Date = new Date()): Promise<VaultOutcome<Vault>> =>
{
    if (vaultPerson(config) === undefined)
    {
        return refused("사람이 로그인해야 금고를 보관할 수 있어요.", 403);
    }

    const archived = await config.store.archiveVault(config.tenantId, id, now.toISOString());

    return archived === undefined ? refused("금고가 없어요.", 404) : ok(archived);
};

/** 지운다. 만든 사람과 조직의 소유자만 한다 */
export const deleteVault = async (id: string, config: KernelConfig): Promise<VaultOutcome<true>> =>
{
    const person = vaultPerson(config);
    const vault = await config.store.getVault(config.tenantId, id);

    if (vault === undefined)
    {
        return refused("금고가 없어요.", 404);
    }

    if (person === undefined || (config.principal.kind === "person" && config.principal.role !== "owner" && vault.createdBy !== person.userId))
    {
        return refused("금고는 만든 사람이나 조직의 소유자만 지울 수 있어요.", 403);
    }

    return (await config.store.deleteVault(config.tenantId, id)) ? ok(true) : refused("금고가 없어요.", 404);
};

/**
 * 금고를 고르는 자리(배포 · 세션)의 선택지. 보관하지 않은 금고만, 이름순이다.
 *
 * ⚠ 값은 물론 자격 증명의 이름도 싣지 않는다. 고르는 자리가 아는 것은 금고의 번호 · 이름 · 줄 수뿐이다.
 */
export const listVaultChoices = async (config: KernelConfig): Promise<ReadonlyArray<VaultChoice>> =>
{
    const vaults = (await config.store.listVaults(config.tenantId)).filter((vault) => vault.archivedAt === undefined);
    const choices = await Promise.all(vaults.map(async (vault): Promise<VaultChoice> => ({
        id: vault.id,
        name: vault.name,
        credentials: (await config.store.listVaultCredentials(config.tenantId, vault.id)).filter((credential) => credential.archivedAt === undefined).length,
    })));

    return choices.sort((left, right) => left.name.localeCompare(right.name, "ko"));
};
