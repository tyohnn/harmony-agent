import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore, type CredentialDraft } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, localConfig, systemKernel, type KernelConfig } from "./config";
import { unseal, vaultKey } from "./vault";
import { addCredential, archiveCredential, deleteCredential, listCredentials, sealContextOf } from "./vault-credentials";
import { archiveVault, createVault, deleteVault, getVault, listVaultChoices, listVaults, renameVault } from "./vaults";

/**
 * 자격 증명 금고의 커널 쪽(2026-11-08). 값은 봉인해 두고 어떤 읽기 길도 값을 돌려주지 않는다.
 */
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
const SECRET = "sk-live-아주-비밀-1234567890";
let root = "";
let me: KernelConfig;
let colleague: KernelConfig;

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-vaults-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(async () =>
{
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);
    await ensureTenant(me);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
});

const bearer = (token = SECRET): CredentialDraft => ({ type: "bearer", name: "노션", serverUrl: "https://mcp.notion.com/mcp", token });

const envVar = (patch: Partial<Extract<CredentialDraft, { type: "env_var" }>> = {}): CredentialDraft => ({
    type: "env_var", envName: "MY_API_KEY", value: SECRET, networking: { type: "limited", allowedHosts: ["api.example.com"] }, injection: { headers: true, body: false }, acknowledged: true, ...patch,
});

const vaultId = async (config: KernelConfig = me, name = "운영"): Promise<string> =>
{
    const made = await createVault(name, config);

    if (!made.ok)
    {
        throw new Error(made.reason);
    }

    return made.value.id;
};

describe("금고", () =>
{
    it("금고를 만들면 만든 사람의 이름과 함께 목록에 서고, 이름은 앞뒤 빈칸을 걷는다", async () =>
    {
        const id = await vaultId(me, "  운영  ");
        const [row] = await listVaults(me);

        expect(row).toMatchObject({ vault: { id, name: "운영" }, createdByName: me.principal.kind === "person" ? me.principal.name : "", credentials: 0 });
    });

    it("이름이 비었거나 255자를 넘으면 만들지 못하고, 사람 없이 도는 길은 만들지 못한다", async () =>
    {
        expect(await createVault("   ", me)).toMatchObject({ ok: false, status: 400 });
        expect(await createVault("가".repeat(256), me)).toMatchObject({ ok: false, status: 400 });
        expect(await createVault("시스템", systemKernel(me.tenantId, "schedule", me))).toMatchObject({ ok: false, status: 403 });
    });

    it("이름을 바꾸고 보관하면 읽기만 한다: 이름 바꾸기는 409, 자격 증명 넣기도 409 다", async () =>
    {
        const id = await vaultId();

        expect(await renameVault(id, "새 이름", me)).toMatchObject({ ok: true, value: { name: "새 이름" } });
        expect(await archiveVault(id, me)).toMatchObject({ ok: true });
        expect(await renameVault(id, "또", me)).toMatchObject({ ok: false, status: 409 });
        expect(await addCredential(id, bearer(), me)).toMatchObject({ kind: "refused", status: 409 });
        expect((await getVault(id, me))?.vault.archivedAt).toBeDefined();
    });

    it("지우기는 만든 사람과 소유자만 한다. 지우면 안의 자격 증명도 사라진다", async () =>
    {
        const mine = await vaultId(me, "내 것");
        const theirs = await vaultId(colleague, "동료 것");

        await addCredential(theirs, bearer(), colleague);

        expect(await deleteVault(mine, colleague)).toMatchObject({ ok: false, status: 403 });
        expect(await deleteVault(theirs, me)).toMatchObject({ ok: true });
        expect(await me.store.listVaultCredentials(me.tenantId, theirs)).toEqual([]);
        expect(await deleteVault(theirs, me)).toMatchObject({ ok: false, status: 404 });
    });

    it("고르는 자리의 선택지는 보관하지 않은 금고의 번호 · 이름 · 줄 수뿐이다", async () =>
    {
        const kept = await vaultId(me, "가 금고");
        const gone = await vaultId(me, "나 금고");

        await addCredential(kept, bearer(), me);
        await archiveVault(gone, me);

        expect(await listVaultChoices(me)).toEqual([{ id: kept, name: "가 금고", credentials: 1 }]);
    });
});

describe("자격 증명", () =>
{
    it("Bearer 토큰은 봉인해서 두고, 같은 열쇠와 문맥으로만 풀린다", async () =>
    {
        const id = await vaultId();
        const written = await addCredential(id, bearer(), me);

        if (written.kind !== "saved")
        {
            throw new Error("넣지 못했어요");
        }

        const [stored] = await me.store.listVaultCredentials(me.tenantId, id);
        const key = vaultKey(root);

        expect(stored?.sealed).toBeDefined();
        expect(stored?.sealed).not.toContain(SECRET);

        if (!key.ok || stored?.sealed === undefined)
        {
            throw new Error("열쇠가 없어요");
        }

        expect(unseal([key.key], stored.sealed, sealContextOf(me.tenantId, id, written.credential.id))).toBe(SECRET);
        expect(unseal([key.key], stored.sealed, sealContextOf(me.tenantId, id, "다른-번호"))).toBeUndefined();
    });

    it("값은 목록과 상세 어디에도 돌아오지 않는다: 값도 봉인한 글도 없고 값이 있는지만 안다", async () =>
    {
        const id = await vaultId();

        await addCredential(id, bearer(), me);
        await addCredential(id, envVar(), me);
        await addCredential(id, { type: "mcp_oauth", serverUrl: "https://mcp.example.com/mcp" }, me);

        const listed = await listCredentials(id, me);
        const text = JSON.stringify([listed, await listVaults(me), await getVault(id, me), await listVaultChoices(me)]);

        expect(listed).toHaveLength(3);
        expect(text).not.toContain(SECRET);
        expect(text).not.toContain("sealed");
        expect(text).not.toContain("v1.");
        expect(Object.fromEntries(listed.map((row) => [row.type, row.hasValue]))).toEqual({ bearer: true, env_var: true, mcp_oauth: false });
    });

    it("환경 변수는 확인 표시와 호스트가 있어야 받고, 고칠 곳을 칸 이름과 함께 돌려준다", async () =>
    {
        const id = await vaultId();

        expect(await addCredential(id, envVar({ acknowledged: false }), me)).toMatchObject({ kind: "invalid", issues: [{ kind: "not_acknowledged", at: "acknowledged" }] });
        expect(await addCredential(id, envVar({ networking: { type: "limited", allowedHosts: [] } }), me)).toMatchObject({ kind: "invalid", issues: [{ kind: "hosts_missing" }] });
        expect(await addCredential(id, envVar({ networking: { type: "limited", allowedHosts: ["not a host"] } }), me)).toMatchObject({ kind: "invalid", issues: [{ kind: "host_invalid" }] });
        expect(await addCredential(id, envVar({ injection: { headers: false, body: false } }), me)).toMatchObject({ kind: "invalid", issues: [{ kind: "injection_missing" }] });
        expect(await addCredential(id, envVar({ envName: "1BAD" }), me)).toMatchObject({ kind: "invalid", issues: [{ kind: "env_name_invalid" }] });
        expect(await addCredential(id, envVar({ value: "" }), me)).toMatchObject({ kind: "invalid", issues: [{ kind: "value_missing" }] });
        expect(await listCredentials(id, me)).toEqual([]);
    });

    it("제한 없는 환경 변수는 호스트 없이 받고, 이름을 비우면 변수 이름이 이름이 된다", async () =>
    {
        const id = await vaultId();
        const written = await addCredential(id, envVar({ networking: { type: "unrestricted" } }), me);

        expect(written).toMatchObject({ kind: "saved", credential: { name: "MY_API_KEY", envName: "MY_API_KEY", networking: { type: "unrestricted" }, acknowledged: true } });
    });

    it("MCP OAuth 는 연결 전으로 두고, 주소가 틀리면 받지 않는다", async () =>
    {
        const id = await vaultId();

        expect(await addCredential(id, { type: "mcp_oauth", serverUrl: "ftp://x" }, me)).toMatchObject({ kind: "invalid", issues: [{ kind: "url_invalid" }] });
        expect(await addCredential(id, { type: "mcp_oauth", serverUrl: "https://user:pw@mcp.example.com" }, me)).toMatchObject({ kind: "invalid" });
        expect(await addCredential(id, { type: "mcp_oauth", serverUrl: "https://mcp.example.com/mcp" }, me)).toMatchObject({
            kind: "saved", credential: { type: "mcp_oauth", name: "mcp.example.com", connection: "not_connected", hasValue: false },
        });
    });

    it("보관한 자격 증명은 목록에 남고, 지우면 사라진다", async () =>
    {
        const id = await vaultId();
        const written = await addCredential(id, bearer(), me);

        if (written.kind !== "saved")
        {
            throw new Error("넣지 못했어요");
        }

        expect(await archiveCredential(id, written.credential.id, me)).toMatchObject({ ok: true, value: { archivedAt: expect.any(String) } });
        expect(await listCredentials(id, me)).toHaveLength(1);
        expect(await deleteCredential(id, written.credential.id, me)).toMatchObject({ ok: true });
        expect(await listCredentials(id, me)).toEqual([]);
        expect(await deleteCredential(id, written.credential.id, me)).toMatchObject({ ok: false, status: 404 });
    });

    it("다른 조직의 금고에는 넣지도 읽지도 못한다", async () =>
    {
        const id = await vaultId();
        const other = kernelFor("00000000-0000-4000-8000-0000000000aa", me.principal, me);

        expect(await addCredential(id, bearer(), other)).toMatchObject({ kind: "refused", status: 404 });
        expect(await listVaults(other)).toEqual([]);
        expect(await getVault(id, other)).toBeUndefined();
    });
});
