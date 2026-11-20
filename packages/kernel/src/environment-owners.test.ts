import { randomUUID } from "node:crypto";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { blankConfig, blankEnvironmentDraft, memoryStore, type EnvironmentDraft, type AgentInstance } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { computerView, restartComputer, startComputer } from "./computers";
import { kernelFor, systemKernel, type KernelConfig } from "./config";
import {
    archiveEnvironment,
    chooseEnvironment,
    createEnvironment,
    deleteEnvironment,
    ownEnvironment,
    listEnvironments,
    openEnvironmentSecrets,
    seatSecrets,
    setDeploymentEnvironment,
    updateEnvironment,
} from "./environments";
import { createAgent, hire } from "./instances";
import { withSessionRunner } from "./runner";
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

const userOf = (config: KernelConfig): string => (config.principal.kind === "person" ? config.principal.userId : "");

/** 환경이 적히지 않은 고용한 에이전트(하모니처럼 DB 에 바로 고용한 에이전트). 고용한 사람은 그 설정의 사람이다 */
const bareDeployment = async (hirer: KernelConfig = owner): Promise<AgentInstance | undefined> =>
{
    const agent = await createAgent(blankConfig("환경 없는 에이전트"), hirer);
    const memory = await hirer.store.createMemoryStore(hirer.tenantId, { id: randomUUID(), name: "환경 없는 에이전트", createdAt: new Date().toISOString() });

    return hirer.store.hire(hirer.tenantId, { id: randomUUID(), agentId: agent.id, name: "환경 없는 에이전트", home: "/homes/bare", memoryStoreId: memory.id, hiredAt: new Date().toISOString(), hiredBy: userOf(hirer) });
};

/**
 * 고용한 사람과 적힌 환경의 주인이 다른 고용한 에이전트. 고용은 내 환경만 고르므로(2026-11-19) 지금은 DB 에 바로 적은 옛 줄에만 있다.
 * 컴퓨터는 그 환경으로 뜬다
 */
const hiredWithOthersEnvironment = async (name: string, hirer: KernelConfig, environmentId: string): Promise<string> =>
{
    const agent = await createAgent(blankConfig(name), hirer);
    const memory = await hirer.store.createMemoryStore(hirer.tenantId, { id: randomUUID(), name, createdAt: new Date().toISOString() });
    const hired = await hirer.store.hire(hirer.tenantId, { id: randomUUID(), agentId: agent.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: new Date().toISOString(), hiredBy: userOf(hirer), environmentId });

    await startComputer(hired?.id ?? "", hirer, { fresh: true, now: new Date() });

    return hired?.id ?? "";
};

/** 그 사람이 실행 주체인 턴의 설정 */
const runnerConfig = (config: KernelConfig): KernelConfig => ({ ...config, runner: { kind: "person", userId: config.principal.kind === "person" ? config.principal.userId : "" } });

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
        expect(await ownEnvironment(theirs, owner)).toBeUndefined();
        expect(await ownEnvironment(mine, colleague)).toBeUndefined();
        expect(await ownEnvironment(theirs, colleague)).toMatchObject({ id: theirs, name: "동료의 환경" });
    });

    it("두 사람: 에이전트를 고용하거나 환경을 바꿀 때 남의 환경을 고르면 거절한다", async () =>
    {
        const theirs = await made("동료의 환경", colleague);
        const deployment = await deploy("내 에이전트", owner) ?? "";
        const agent = await createAgent(blankConfig("남의 환경으로"), owner);

        expect(await chooseEnvironment(theirs, owner)).toEqual({ kind: "missing" });
        expect(await hire(agent.id, { name: "남의 환경으로", environmentId: theirs }, owner)).toBeUndefined();
        expect(await setDeploymentEnvironment(deployment, theirs, owner)).toBe("environment_missing");
        expect((await owner.store.getAgentInstance(owner.tenantId, deployment))?.environmentId).not.toBe(theirs);
    });

    it("두 사람: 다른 사람의 환경이 적힌 고용한 에이전트의 환경은 바꾸지 못한다", async () =>
    {
        const theirs = await made("동료의 환경", colleague);
        const mine = await made("내 환경", owner);
        const deployment = await deploy("동료의 에이전트", colleague, theirs) ?? "";
        const legacy = await hiredWithOthersEnvironment("동료의 환경이 적힌 내 에이전트", owner, theirs);
        const bare = await bareDeployment();

        // ⚠ 남이 고용한 에이전트는 없는 것이다(2026-11-20). 내가 고용했어도 남의 환경이 적혔으면 그 환경의 주인만 바꾼다
        expect(await setDeploymentEnvironment(deployment, mine, owner)).toBeUndefined();
        expect((await owner.store.getAgentInstance(owner.tenantId, deployment))?.environmentId).toBe(theirs);
        expect(await setDeploymentEnvironment(legacy, mine, owner)).toBe("view-only");
        // ⚠ 환경이 적히지 않은 고용한 에이전트는 고용한 사람이 자기 환경을 적는다
        expect(await setDeploymentEnvironment(bare?.id ?? "", mine, owner)).toMatchObject({ environmentId: mine });
        expect(await setDeploymentEnvironment(bare?.id ?? "", theirs, colleague)).toBeUndefined();
        const second = await made("동료의 둘째 환경", colleague);

        expect(await setDeploymentEnvironment(deployment, second, colleague)).toMatchObject({ environmentId: second });
    });

    it("두 사람: 조직 소유자가 다른 사람 환경의 비밀이나 설정을 바꾸려 하면 404 다(볼 수 없는 환경)", async () =>
    {
        const theirs = await made("동료의 환경", colleague, { secrets: { env_vars: [{ name: "MY_API_KEY", value: SECRET }], network: [] } });
        const unrestricted = draft("동료의 환경", { config: { type: "cloud", networking: { type: "unrestricted" } } });

        expect(await updateEnvironment(theirs, unrestricted, owner)).toBeUndefined();
        expect(await updateEnvironment(theirs, draft("이름만", { secrets: { env_vars: [{ name: "MY_API_KEY", value: "소유자의 값" }], network: [] } }), owner)).toBeUndefined();
        expect(await archiveEnvironment(theirs, owner)).toBeUndefined();
        expect(await deleteEnvironment(theirs, owner)).toBeUndefined();
        expect(await ownEnvironment(theirs, colleague)).toMatchObject({ name: "동료의 환경", config: { networking: { type: "limited" } } });
        expect((await openEnvironmentSecrets(theirs, colleague))?.env).toEqual({ MY_API_KEY: SECRET });
        expect(await updateEnvironment(theirs, unrestricted, colleague)).toMatchObject({ kind: "saved", environment: { config: { networking: { type: "unrestricted" } } } });
    });

    it("사람이 시작하지 않은 고용한 에이전트의 턴(일정 · 웹훅)도 그 고용한 에이전트에 적힌 환경으로 돌고, 비밀은 실행 주체가 그 환경의 주인일 때만 싣는다", async () =>
    {
        const system = systemKernel(owner.tenantId, "schedule", owner);
        const chosen = await made("동료의 에이전트 환경", colleague, { secrets: { env_vars: [{ name: "MY_API_KEY", value: SECRET }], network: [] } });
        const plain = await owner.store.getAgentInstance(owner.tenantId, await deploy("고르지 않은 에이전트", colleague) ?? "");
        const picked = await owner.store.getAgentInstance(owner.tenantId, await deploy("고른 에이전트", colleague, chosen) ?? "");
        const theirDefault = (await listEnvironments(colleague)).find((row) => row.isDefault);

        // ⚠ 환경을 고르지 않은 고용한 에이전트는 만든 사람의 기본 환경을 적는다
        expect(plain?.environmentId).toBe(theirDefault?.id);
        expect(await seatComputer(picked, system)).toEqual({ vcpus: 2, networking: { type: "limited", allowed_hosts: ["api.example.com"] } });
        expect(await seatComputer(plain, system)).toEqual({ vcpus: 2, networking: { type: "unrestricted" } });
        // ⚠ 맡은 프로젝트가 없어 실행 주체가 아무도 아닌 턴은 비밀 없이 돈다
        expect(await seatSecrets(picked, {}, undefined, system)).toBeUndefined();

        // ⚠ 환경이 적히지 않은 고용한 에이전트(하모니)는 실행 주체의 기본 환경으로, 실행 주체가 없으면 기본 설정으로 돈다
        const bare = await bareDeployment();

        await updateEnvironment(theirDefault?.id ?? "", { ...draft("기본", { secrets: { env_vars: [{ name: "MINE", value: "동료" }], network: [] } }) }, colleague);

        expect(await seatComputer(bare, system)).toEqual({ vcpus: 2, networking: { type: "unrestricted" } });
        expect(await seatSecrets(bare, {}, undefined, system)).toBeUndefined();
        expect(await seatComputer(bare, { ...system, runner: { kind: "person", userId: COLLEAGUE_USER.id } })).toEqual({ vcpus: 2, networking: { type: "limited", allowed_hosts: ["api.example.com"] } });
        expect((await seatSecrets(bare, { openedBy: COLLEAGUE_USER.id }, COLLEAGUE_USER.id, { ...system, runner: { kind: "person", userId: COLLEAGUE_USER.id } }))?.env).toEqual({ MINE: "동료" });
    });

    it("두 사람: 고용한 에이전트에 적힌 환경의 비밀은 그 고용한 에이전트의 턴을 시작한 사람이 환경의 주인이 아니면 싣지 않고, 설정 · 컴퓨터는 그대로 따른다", async () =>
    {
        const theirs = await made("동료의 환경", colleague, { secrets: { env_vars: [{ name: "MY_API_KEY", value: SECRET }], network: [] } });
        const deployment = await owner.store.getAgentInstance(owner.tenantId, await deploy("동료의 에이전트", colleague, theirs) ?? "");
        const mine = runnerConfig(owner);
        const ownerId = owner.principal.kind === "person" ? owner.principal.userId : "";

        expect(await seatSecrets(deployment, { openedBy: ownerId }, ownerId, mine)).toBeUndefined();
        expect(await seatSecrets(deployment, { channel: { kind: "team", teamId: "t1" } }, ownerId, mine)).toBeUndefined();
        expect(await seatComputer(deployment, mine)).toEqual({ vcpus: 2, networking: { type: "limited", allowed_hosts: ["api.example.com"] } });
        expect((await seatSecrets(deployment, { openedBy: COLLEAGUE_USER.id }, COLLEAGUE_USER.id, runnerConfig(colleague)))?.env).toEqual({ MY_API_KEY: SECRET });
    });

    it("두 사람: 여러 사람이 말하는 팀 채널 세션과 맡은 프로젝트가 없는 고용한 에이전트의 자리 없는 세션에는 고용한 에이전트에 적힌 환경의 비밀도 싣지 않는다", async () =>
    {
        const theirs = await made("동료의 환경", colleague, { secrets: { env_vars: [{ name: "MY_API_KEY", value: SECRET }], network: [] } });
        const deployment = await owner.store.getAgentInstance(owner.tenantId, await deploy("동료의 에이전트", colleague, theirs) ?? "");
        const asOwner = runnerConfig(colleague);

        // ⚠ 실행 주체가 환경의 주인이어도 팀 채널과, 맡은 프로젝트가 없는 고용한 에이전트의 자리 없는 세션(누구나 지금 실행을 한다)에는 싣지 않는다
        expect(await seatSecrets(deployment, { channel: { kind: "team", teamId: "t1" } }, COLLEAGUE_USER.id, asOwner)).toBeUndefined();
        expect(await seatSecrets(deployment, {}, COLLEAGUE_USER.id, asOwner)).toBeUndefined();
        expect((await seatSecrets(deployment, { openedBy: COLLEAGUE_USER.id }, COLLEAGUE_USER.id, asOwner))?.env).toEqual({ MY_API_KEY: SECRET });
    });

    it("프로젝트 채널의 세션과 프로젝트를 맡은 고용한 에이전트의 사람 없이 연 세션은 만든 사람만 턴을 시작하므로 만든 사람의 환경 비밀을 싣는다", async () =>
    {
        const mine = await made("내 환경", owner, { secrets: { env_vars: [{ name: "MY_API_KEY", value: SECRET }], network: [] } });
        const deploymentId = await deploy("내 코디네이터", owner, mine) ?? "";
        // ⚠ 프로젝트의 코디네이터는 늘 하모니라(2026-11-17) 그 고용한 에이전트가 맡은 프로젝트는 DB 에 바로 세운다
        const opened = await owner.store.createProject(owner.tenantId, { id: randomUUID(), name: "내 프로젝트", createdAt: new Date().toISOString(), createdBy: owner.principal.kind === "person" ? owner.principal.userId : "", pinned: false, coordinator: { type: "instance", instanceId: deploymentId } });
        const projectId = opened?.id ?? "";
        const deployment = await owner.store.getAgentInstance(owner.tenantId, deploymentId);
        const scheduled: KernelConfig = { ...systemKernel(owner.tenantId, "schedule", owner), runner: { kind: "person", userId: owner.principal.kind === "person" ? owner.principal.userId : "" } };

        expect(opened).toBeDefined();
        expect((await seatSecrets(deployment, {}, undefined, scheduled))?.env).toEqual({ MY_API_KEY: SECRET });
        // ⚠ 프로젝트는 만든 사람 한 명의 것이라(2026-11-17) 트리거가 연 그 프로젝트 채널의 스레드도 만든 사람의 턴이다
        expect((await seatSecrets(deployment, { channel: { kind: "project", projectId } }, undefined, scheduled))?.env).toEqual({ MY_API_KEY: SECRET });
    });

    it("두 사람: 환경이 적히지 않은 고용한 에이전트의 턴은 팀 채널 세션에서 말을 보낸 사람의 기본 환경 비밀을 싣지 않고, 프로젝트 채널 · 사람이 연 세션에는 실행 주체의 기본 환경 비밀을 싣는다", async () =>
    {
        const theirDefault = (await listEnvironments(colleague)).find((row) => row.isDefault);
        const bare = await bareDeployment();
        const theirs = runnerConfig(colleague);

        await updateEnvironment(theirDefault?.id ?? "", draft("기본", { secrets: { env_vars: [{ name: "MINE", value: "동료" }], network: [] } }), colleague);

        expect(await seatSecrets(bare, { channel: { kind: "team", teamId: "t1" } }, COLLEAGUE_USER.id, theirs)).toBeUndefined();
        expect((await seatSecrets(bare, { channel: { kind: "project", projectId: "p1" } }, COLLEAGUE_USER.id, theirs))?.env).toEqual({ MINE: "동료" });
        expect((await seatSecrets(bare, { openedBy: COLLEAGUE_USER.id }, COLLEAGUE_USER.id, theirs))?.env).toEqual({ MINE: "동료" });
        expect((await seatSecrets(undefined, { openedBy: COLLEAGUE_USER.id }, COLLEAGUE_USER.id, theirs))?.env).toEqual({ MINE: "동료" });
        expect(await seatSecrets(undefined, { channel: { kind: "team", teamId: "t1" } }, COLLEAGUE_USER.id, theirs)).toBeUndefined();
    });

    it("두 사람: 조직 소유자가 다른 사람이 연 세션에 말을 보내면 그 턴에는 세션을 연 사람의 환경 비밀을 싣지 않는다", async () =>
    {
        const theirDefault = (await listEnvironments(colleague)).find((row) => row.isDefault);
        const theirs = await made("동료의 환경", colleague, { secrets: { env_vars: [{ name: "MY_API_KEY", value: SECRET }], network: [] } });
        const deployment = await owner.store.getAgentInstance(owner.tenantId, await deploy("동료의 에이전트", colleague, theirs) ?? "");
        const ownerId = owner.principal.kind === "person" ? owner.principal.userId : "";
        const header = { kind: "header", version: 1, prompt: "env 를 보여 줘", model: "m", recordedAt: new Date().toISOString(), sdkVersion: "0", mode: "real" } as const;
        const opened = await owner.store.createSession({ id: randomUUID(), tenantId: owner.tenantId, header, createdAt: new Date().toISOString(), openedBy: COLLEAGUE_USER.id });

        await updateEnvironment(theirDefault?.id ?? "", draft("기본", { secrets: { env_vars: [{ name: "MINE", value: "동료" }], network: [] } }), colleague);

        // ⚠ 실행 주체는 세션을 연 동료이지만(`runnerOf`), 말을 보낸 사람은 조직 소유자다
        const ownersTurn = await withSessionRunner(opened.id, owner, ownerId);
        const theirTurn = await withSessionRunner(opened.id, owner, COLLEAGUE_USER.id);

        expect(ownersTurn.runner).toEqual({ kind: "person", userId: COLLEAGUE_USER.id });
        expect(await seatSecrets(undefined, { openedBy: COLLEAGUE_USER.id }, ownerId, ownersTurn)).toBeUndefined();
        expect(await seatSecrets(deployment, { openedBy: COLLEAGUE_USER.id }, ownerId, ownersTurn)).toBeUndefined();
        expect((await seatSecrets(undefined, { openedBy: COLLEAGUE_USER.id }, COLLEAGUE_USER.id, theirTurn))?.env).toEqual({ MINE: "동료" });
        expect((await seatSecrets(deployment, { openedBy: COLLEAGUE_USER.id }, COLLEAGUE_USER.id, theirTurn))?.env).toEqual({ MY_API_KEY: SECRET });
    });

    it("두 사람: 고용한 에이전트의 컴퓨터를 남이 보면 환경의 이름과 옛 설정인지만 받고, 설정 · 컴퓨터 · 메타데이터 · 비밀의 이름은 받지 않는다", async () =>
    {
        const theirs = await made("동료의 환경", colleague, { metadata: { team: "growth-비밀팀" }, secrets: { env_vars: [{ name: "MY_API_KEY", value: SECRET }], network: [{ host: "api.github.com", header: "X-Token", value: SECRET }] } });
        const deployment = await hiredWithOthersEnvironment("동료의 환경이 적힌 내 에이전트", owner, theirs);

        await updateEnvironment(theirs, draft("동료의 환경", { config: { type: "cloud", networking: { type: "unrestricted" } }, metadata: { team: "growth-비밀팀" } }), colleague);

        const seen = await computerView(deployment, owner);

        expect(seen).toEqual({ kind: "others", environment: { name: "동료의 환경" }, drift: "changed" });
        expect(JSON.stringify(seen)).not.toMatch(/api\.example\.com|api\.github\.com|MY_API_KEY|X-Token|growth|unrestricted/);
        // 남이 고용한 에이전트의 컴퓨터는 환경의 주인에게도 없는 것이다(2026-11-20)
        expect(await computerView(deployment, colleague)).toBeUndefined();
    });

    it("두 사람: 고용한 에이전트의 컴퓨터는 고용한 사람이 그 고용한 에이전트에 적힌 환경의 주인일 때만 새 설정으로 다시 띄우고, 남이 고용한 에이전트는 없는 것이다(missing)", async () =>
    {
        const theirs = await made("동료의 환경", colleague);
        const deployment = await deploy("동료의 에이전트", colleague, theirs) ?? "";
        const legacy = await hiredWithOthersEnvironment("동료의 환경이 적힌 내 에이전트", owner, theirs);
        const before = await owner.store.getComputer(owner.tenantId, deployment);
        const later = new Date("2030-01-01T00:00:00.000Z");

        expect(await restartComputer(deployment, owner, later)).toBe("missing");
        expect(await restartComputer(legacy, owner, later)).toBe("view-only");
        expect((await owner.store.getComputer(owner.tenantId, deployment))?.bootedAt).toBe(before?.bootedAt);
        expect(await restartComputer(deployment, colleague, later)).toMatchObject({ bootedAt: later.toISOString() });
        expect(await restartComputer("00000000-0000-4000-8000-000000000000", colleague)).toBe("missing");
    });

    it("두 사람: 남의 환경으로 뜬 컴퓨터를 내 환경으로 옮긴 뒤 보면 옛 설정을 받지 않는다", async () =>
    {
        const theirs = await made("동료의 환경", colleague, { config: { type: "cloud", networking: { type: "limited", allowed_hosts: ["internal.growth.example"] } } });
        const mine = await made("내 환경", owner);
        const deployment = await hiredWithOthersEnvironment("동료의 환경이 적힌 내 에이전트", owner, theirs);

        // ⚠ 남의 환경이 적힌 고용한 에이전트는 내가 옮기지 못해서, 그 주인이 옮긴 뒤처럼 DB 에 바로 적는다
        expect(await owner.store.updateAgentInstance(owner.tenantId, deployment, { environmentId: mine }, new Date().toISOString())).toMatchObject({ environmentId: mine });

        const seen = await computerView(deployment, owner);

        expect(seen).toMatchObject({ kind: "full", environment: { id: mine }, drift: "moved", changed: [], computer: { environmentId: theirs, status: "running" } });
        expect(seen?.kind === "full" ? seen.computer?.spec : "없음").toBeUndefined();
        expect(JSON.stringify(seen)).not.toMatch(/internal\.growth\.example/);
    });
});
