import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { blankConfig, blankEnvironmentDraft, memoryStore, type EnvironmentDraft, type EnvironmentSecretsDraft } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, type KernelConfig } from "./config";
import { createEnvironment, defaultEnvironmentOf, getEnvironment, listEnvironments, openEnvironmentSecrets, seatSecrets, secretContextOf, secretsEditable, setDeploymentEnvironment, updateEnvironment } from "./environments";
import { createAgent, hire } from "./instances";
import { tempRoot } from "./testing/root";
import { unseal, vaultKey } from "./vault";

/**
 * 환경의 비밀(2026-11-08, `docs/decisions/2026-11-08-금고-대신-환경.md`). 환경 변수 · 네트워크 시크릿의 값은 받은 자리에서 봉인하고 어떤 읽기 길도
 * 값을 돌려주지 않는다. 삭제한 금고의 「값은 목록과 상세 어디에도 돌아오지 않는다」를 옮겨 왔다.
 */
const SECRET = "sk-live-아주-비밀-1234567890";
const TOKEN = "Bearer ghp_아주비밀토큰_0987654321";
const temp = tempRoot("kernel-environment-secrets-");
let config: KernelConfig;

beforeEach(() =>
{
    config = { ...temp.config, store: memoryStore() };
});

afterAll(() => temp.cleanup());

const secrets = (patch: Partial<EnvironmentSecretsDraft> = {}): EnvironmentSecretsDraft => ({
    env_vars: [{ name: "MY_API_KEY", value: SECRET }],
    network: [{ host: "api.github.com", header: "Authorization", value: TOKEN }],
    ...patch,
});

const draft = (patch: Partial<EnvironmentDraft> = {}): EnvironmentDraft => ({ ...blankEnvironmentDraft(), name: "깃허브", secrets: secrets(), ...patch });

const created = async (patch: Partial<EnvironmentDraft> = {}): Promise<string> =>
{
    const written = await createEnvironment(draft(patch), config);

    if (written.kind !== "saved")
    {
        throw new Error(written.kind);
    }

    return written.environment.id;
};

describe("환경의 비밀", () =>
{
    it("값은 만들기 · 고치기의 답과 목록 · 상세 어디에도 돌아오지 않고, 이름 · 호스트 · 헤더만 돌아온다", async () =>
    {
        const written = await createEnvironment(draft(), config);
        const id = written.kind === "saved" ? written.environment.id : "";
        const updated = await updateEnvironment(id, draft({ name: "깃허브 2" }), config);
        const answers = JSON.stringify([written, updated, await listEnvironments(config), await getEnvironment(id, config)]);

        expect(answers).not.toContain(SECRET);
        expect(answers).not.toContain("ghp_");
        expect(answers).not.toContain("v1.");
        expect(await getEnvironment(id, config)).toMatchObject({ secrets: { env_vars: [{ name: "MY_API_KEY" }], network: [{ host: "api.github.com", header: "Authorization" }] } });
    });

    it("DB 에는 봉인한 글만 있고, 그 글은 조직 · 환경 · 줄의 문맥으로만 풀린다", async () =>
    {
        const id = await created();
        const stored = await config.store.environmentSecrets(config.tenantId, id);
        const key = vaultKey(config.root);
        const sealed = stored?.env_vars[0]?.sealed ?? "";

        expect(JSON.stringify(stored)).not.toContain(SECRET);
        expect(key.ok).toBe(true);

        if (key.ok)
        {
            expect(unseal([key.key], sealed, secretContextOf(config.tenantId, id, "env:MY_API_KEY"))).toBe(SECRET);
            expect(unseal([key.key], sealed, secretContextOf(config.tenantId, id, "env:OTHER"))).toBeUndefined();
            expect(unseal([key.key], sealed, secretContextOf(config.tenantId, "other-environment", "env:MY_API_KEY"))).toBeUndefined();
        }
    });

    it("푼 비밀은 셸의 환경 변수와 호스트마다의 헤더다", async () =>
    {
        const id = await created();

        expect(await openEnvironmentSecrets(id, config)).toEqual({ env: { MY_API_KEY: SECRET }, headers: [{ host: "api.github.com", header: "Authorization", value: TOKEN }] });
    });

    it("고칠 때 값을 비운 줄은 지금 값을 두고, 새 값은 바꾸며, 뺀 줄은 삭제하고, 비밀을 보내지 않으면 그대로 둔다", async () =>
    {
        const id = await created();

        await updateEnvironment(id, draft({ secrets: { env_vars: [{ name: "MY_API_KEY" }, { name: "REGION", value: "ap-northeast-2" }], network: [] } }), config);
        expect(await openEnvironmentSecrets(id, config)).toEqual({ env: { MY_API_KEY: SECRET, REGION: "ap-northeast-2" }, headers: [] });

        await updateEnvironment(id, { ...blankEnvironmentDraft(), name: "깃허브" }, config);
        expect((await openEnvironmentSecrets(id, config))?.env).toEqual({ MY_API_KEY: SECRET, REGION: "ap-northeast-2" });

        await updateEnvironment(id, draft({ secrets: { env_vars: [{ name: "MY_API_KEY", value: "새 값" }], network: [] } }), config);
        expect((await openEnvironmentSecrets(id, config))?.env).toEqual({ MY_API_KEY: "새 값" });
    });

    it("새 이름에 값이 없거나, 실행기가 쓰는 이름이거나, 틀린 호스트 · 헤더면 저장하지 않고 고칠 곳을 돌려준다", async () =>
    {
        const id = await created();
        const invalid = await updateEnvironment(id, draft({
            secrets: {
                env_vars: [{ name: "NEW_ONE" }, { name: "ANTHROPIC_API_KEY", value: "x" }, { name: "1BAD", value: "x" }],
                network: [{ host: "https://api.github.com", value: "x" }, { host: "api.example.com", header: "나쁜 헤더", value: "x" }],
            },
        }), config);

        expect(invalid).toMatchObject({
            kind: "invalid",
            issues: [
                { kind: "missing_secret_value", at: "secrets.env_vars.0" },
                { kind: "reserved_env_name", at: "secrets.env_vars.1" },
                { kind: "invalid_env_name", at: "secrets.env_vars.2" },
                { kind: "invalid_secret_host", at: "secrets.network.0" },
                { kind: "invalid_secret_header", at: "secrets.network.1" },
            ],
        });
        expect((await openEnvironmentSecrets(id, config))?.env).toEqual({ MY_API_KEY: SECRET });
    });

    it("봉인할 키가 없는 프로덕션에서는 새 값을 받지 않는다", async () =>
    {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("KERNEL_VAULT_KEY", "");

        try
        {
            expect(await createEnvironment(draft(), config)).toEqual({ kind: "sealed_unavailable" });
            expect(await listEnvironments(config)).toHaveLength(1);
        }
        finally
        {
            vi.unstubAllEnvs();
        }
    });

    it("비밀은 조직 소유자와 만든 사람만 바꾸고, 다른 구성원은 나머지 칸만 고친다. 바꾸지 않은 비밀을 그대로 보내는 것은 누구에게나 받는다", async () =>
    {
        const colleague = kernelFor(config.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, config);
        const id = await created();
        const same = { env_vars: [{ name: "MY_API_KEY" }], network: [{ host: "api.github.com", header: "Authorization" }] };
        const environment = await getEnvironment(id, config);

        expect(environment?.createdBy).toBe(me(config));
        expect(environment === undefined ? undefined : secretsEditable(environment, colleague)).toBe(false);
        expect(await updateEnvironment(id, draft({ name: "고친 이름", secrets: same }), colleague)).toMatchObject({ kind: "saved", environment: { name: "고친 이름" } });
        expect(await updateEnvironment(id, draft({ secrets: { env_vars: [{ name: "MY_API_KEY", value: "남의 토큰" }], network: same.network } }), colleague)).toEqual({ kind: "secrets_forbidden" });
        expect(await updateEnvironment(id, draft({ secrets: { env_vars: [], network: same.network } }), colleague)).toEqual({ kind: "secrets_forbidden" });
        expect((await openEnvironmentSecrets(id, config))?.env).toEqual({ MY_API_KEY: SECRET });

        const theirs = await createEnvironment(draft({ name: "동료의 환경" }), colleague);
        const theirId = theirs.kind === "saved" ? theirs.environment.id : "";

        expect(await updateEnvironment(theirId, draft({ secrets: { env_vars: [], network: [] } }), colleague)).toMatchObject({ kind: "saved" });
        expect(await updateEnvironment(theirId, draft({ secrets: { env_vars: [{ name: "OWNER_SET", value: "x" }], network: [] } }), config)).toMatchObject({ kind: "saved" });
        expect(secretsEditable(await defaultEnvironmentOf(config), colleague)).toBe(false);
        expect(secretsEditable(await defaultEnvironmentOf(config), config)).toBe(true);
    });

    it("자리의 비밀은 고용한 에이전트의 컴퓨터가 뜬 환경의 것이고, 고용한 에이전트의 환경을 바꿔도 다시 띄우기 전에는 뜬 환경의 비밀이며, 고용한 에이전트 없는 세션은 기본 환경의 비밀이다", async () =>
    {
        const first = await created({ name: "첫 환경" });
        const second = await created({ name: "둘째 환경", secrets: { env_vars: [{ name: "OTHER", value: "둘째" }], network: [] } });
        const agent = await createAgent(blankConfig("비서"), config);
        const deployment = await hire(agent.id, { name: "비서", environmentId: first }, config);

        expect(deployment).toBeDefined();

        if (deployment === undefined)
        {
            return;
        }

        expect(await seatSecrets(deployment, config)).toEqual({ env: { MY_API_KEY: SECRET }, headers: [{ host: "api.github.com", header: "Authorization", value: TOKEN }] });
        await setDeploymentEnvironment(deployment.id, second, config);
        expect((await seatSecrets(deployment, config))?.env).toEqual({ MY_API_KEY: SECRET });
        expect(await seatSecrets(undefined, config)).toBeUndefined();
    });

    it("DB 에 바로 적힌 줄이라도 실을 때 실행기의 이름과 와일드카드 호스트는 빼고 연다", async () =>
    {
        const id = await created();
        const stored = await config.store.environmentSecrets(config.tenantId, id);
        const sealed = stored?.env_vars[0]?.sealed ?? "";

        await config.store.updateEnvironment(config.tenantId, id, { sealedSecrets: { env_vars: [{ name: "CLAUDE_CONFIG_DIR", sealed }, ...(stored?.env_vars ?? [])], network: [{ host: "*.vercel.app", header: "Authorization", sealed }] } }, "2026-11-08T00:00:00.000Z");

        expect(await openEnvironmentSecrets(id, config)).toEqual({ env: { MY_API_KEY: SECRET }, headers: [] });
    });
});

const me = (config: KernelConfig): string | undefined => (config.principal.kind === "person" ? config.principal.userId : undefined);
