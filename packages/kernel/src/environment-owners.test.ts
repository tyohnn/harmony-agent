import { randomUUID } from "node:crypto";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { blankConfig, blankEnvironmentDraft, memoryStore, type EnvironmentDraft } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, systemKernel, type KernelConfig } from "./config";
import {
    archiveEnvironment,
    chooseEnvironment,
    createEnvironment,
    deleteEnvironment,
    getEnvironment,
    listEnvironments,
    openEnvironmentSecrets,
    seatSecrets,
    setDeploymentEnvironment,
    updateEnvironment,
} from "./environments";
import { createAgent, hire } from "./instances";
import { tempRoot } from "./testing/root";
import { seatComputer } from "./turn-real";

/**
 * 환경은 사람의 것이다(2026-11-19, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md` 「환경도 사람의 것」).
 * 두 사람은 로컬 조직의 소유자(`config`)와 구성원인 동료다. 남의 환경은 조직 소유자에게도 없는 환경이다.
 */
const SECRET = "sk-동료의-비밀-1234";
const temp = tempRoot("kernel-environment-owners-");
let owner: KernelConfig;
let colleague: KernelConfig;

beforeEach(() =>
{
    owner = { ...temp.config, store: memoryStore() };
    colleague = kernelFor(owner.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, owner);
});

afterAll(() => temp.cleanup());

const draft = (name: string, patch: Partial<EnvironmentDraft> = {}): EnvironmentDraft => ({
    ...blankEnvironmentDraft(),
    name,
    config: { type: "cloud", networking: { type: "limited", allowed_hosts: ["api.example.com"] } },
    ...patch,
});

const made = async (name: string, config: KernelConfig, patch: Partial<EnvironmentDraft> = {}): Promise<string> =>
{
    const written = await createEnvironment(draft(name, patch), config);

    if (written.kind !== "saved")
    {
        throw new Error(written.kind);
    }

    return written.environment.id;
};

const deploy = async (name: string, config: KernelConfig, environmentId?: string): Promise<string | undefined> =>
{
    const agent = await createAgent(blankConfig(name), config);

    return (await hire(agent.id, { name, ...(environmentId === undefined ? {} : { environmentId }) }, config))?.id;
};

describe("환경의 주인", () =>
{
    it("두 사람: 환경 목록에는 내가 만든 환경만 서고, 남의 환경은 번호로 불러도 404 다", async () =>
    {
        const mine = await made("내 환경", owner);
        const theirs = await made("동료의 환경", colleague);
        const myList = await listEnvironments(owner);
        const theirList = await listEnvironments(colleague);

        expect(myList.map((row) => row.name).sort()).toEqual(["기본", "내 환경"].sort());
        expect(theirList.map((row) => row.name).sort()).toEqual(["기본", "동료의 환경"].sort());
        expect(theirList.every((row) => row.createdBy === COLLEAGUE_USER.id)).toBe(true);
        expect(myList.map((row) => row.id)).not.toContain(theirs);
        expect(await getEnvironment(theirs, owner)).toBeUndefined();
        expect(await getEnvironment(mine, colleague)).toBeUndefined();
        expect(await getEnvironment(theirs, colleague)).toMatchObject({ id: theirs, name: "동료의 환경" });
    });

    it("두 사람: 배포를 만들거나 환경을 바꿀 때 남의 환경을 고르면 거절한다", async () =>
    {
        const theirs = await made("동료의 환경", colleague);
        const deployment = await deploy("내 배포", owner) ?? "";
        const agent = await createAgent(blankConfig("남의 환경으로"), owner);

        expect(await chooseEnvironment(theirs, owner)).toEqual({ kind: "missing" });
        expect(await hire(agent.id, { name: "남의 환경으로", environmentId: theirs }, owner)).toBeUndefined();
        expect(await setDeploymentEnvironment(deployment, theirs, owner)).toBe("environment_missing");
        expect((await owner.store.getAgentInstance(owner.tenantId, deployment))?.environmentId).not.toBe(theirs);
    });

    it("두 사람: 조직 소유자가 다른 사람 환경의 비밀이나 설정을 바꾸려 하면 404 다(볼 수 없는 환경)", async () =>
    {
        const theirs = await made("동료의 환경", colleague, { secrets: { env_vars: [{ name: "MY_API_KEY", value: SECRET }], network: [] } });
        const unrestricted = draft("동료의 환경", { config: { type: "cloud", networking: { type: "unrestricted" } } });

        expect(await updateEnvironment(theirs, unrestricted, owner)).toBeUndefined();
        expect(await updateEnvironment(theirs, draft("이름만", { secrets: { env_vars: [{ name: "MY_API_KEY", value: "소유자의 값" }], network: [] } }), owner)).toBeUndefined();
        expect(await archiveEnvironment(theirs, owner)).toBeUndefined();
        expect(await deleteEnvironment(theirs, owner)).toBeUndefined();
        expect(await getEnvironment(theirs, colleague)).toMatchObject({ name: "동료의 환경", config: { networking: { type: "limited" } } });
        expect((await openEnvironmentSecrets(theirs, colleague))?.env).toEqual({ MY_API_KEY: SECRET });
        expect(await updateEnvironment(theirs, unrestricted, colleague)).toMatchObject({ kind: "saved", environment: { config: { networking: { type: "unrestricted" } } } });
    });

    it("사람이 시작하지 않은 배포의 턴(일정 · 웹훅)도 그 배포에 적힌 환경으로 돈다", async () =>
    {
        const system = systemKernel(owner.tenantId, "schedule", owner);
        const chosen = await made("동료의 배포 환경", colleague, { secrets: { env_vars: [{ name: "MY_API_KEY", value: SECRET }], network: [] } });
        const plain = await owner.store.getAgentInstance(owner.tenantId, await deploy("고르지 않은 배포", colleague) ?? "");
        const picked = await owner.store.getAgentInstance(owner.tenantId, await deploy("고른 배포", colleague, chosen) ?? "");
        const theirDefault = (await listEnvironments(colleague)).find((row) => row.isDefault);

        // ⚠ 환경을 고르지 않은 배포는 만든 사람의 기본 환경을 적는다
        expect(plain?.environmentId).toBe(theirDefault?.id);
        expect((await seatSecrets(picked, system))?.env).toEqual({ MY_API_KEY: SECRET });
        expect(await seatComputer(picked, system)).toEqual({ vcpus: 2, networking: { type: "limited", allowed_hosts: ["api.example.com"] } });
        expect(await seatComputer(plain, system)).toEqual({ vcpus: 2, networking: { type: "unrestricted" } });

        // ⚠ 환경이 적히지 않은 배포(하모니)는 실행 주체의 기본 환경으로, 실행 주체가 없으면 기본 설정으로 돈다
        const agent = await createAgent(blankConfig("환경 없는 배포"), owner);
        const memory = await owner.store.createMemoryStore(owner.tenantId, { id: randomUUID(), name: "환경 없는 배포", createdAt: new Date().toISOString() });
        const bare = await owner.store.hire(owner.tenantId, { id: randomUUID(), agentId: agent.id, name: "환경 없는 배포", home: "/homes/bare", memoryStoreId: memory.id, hiredAt: new Date().toISOString() });

        await updateEnvironment(theirDefault?.id ?? "", { ...draft("기본", { secrets: { env_vars: [{ name: "MINE", value: "동료" }], network: [] } }) }, colleague);

        expect(await seatComputer(bare, system)).toEqual({ vcpus: 2, networking: { type: "unrestricted" } });
        expect(await seatSecrets(bare, system)).toBeUndefined();
        expect(await seatComputer(bare, { ...system, runner: { kind: "person", userId: COLLEAGUE_USER.id } })).toEqual({ vcpus: 2, networking: { type: "limited", allowed_hosts: ["api.example.com"] } });
        expect((await seatSecrets(bare, { ...system, runner: { kind: "person", userId: COLLEAGUE_USER.id } }))?.env).toEqual({ MINE: "동료" });
    });
});
