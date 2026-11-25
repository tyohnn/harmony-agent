import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, emptyLedger, isHarmony, MANAGED_KEY, memoryStore, type Principal, type Store, type UpkeepStore } from "@os-playground/agents";

import { postToChannel } from "./channels";
import { kernelEnv, kernelFor, type KernelConfig, type KernelEnv } from "./config";
import { setDeploymentEnvironment } from "./environments";
import { ensureHarmonyAndDefaultProjects } from "./default-projects";
import { ensureHarmony, harmonyOf } from "./harmony";
import { archiveAgent, createAgent, hire, updateAgent } from "./instances";
import { createOrganization, foundTenant } from "./organizations";
import { inviteToProject, openProject } from "./projects";
import { forgetSessions } from "./registry";
import { runDeployment, setDeploymentStatus } from "./wake";

/**
 * 하모니(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 * 조직이 처음 설 때 고용되고, 조직은 그 에이전트 정의와 고용한 에이전트를 고치지 못하며, 하모니는 DM 에서만 일한다.
 */
const NOW = new Date("2026-11-08T09:00:00.000Z");
const OWNER = { userId: "00000000-0000-4000-8000-0000000002a1", name: "주인" };

const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

afterEach(() => errors.mockClear());

/** 서버가 뜰 때의 맞추기 재료(`UpkeepStore`)도 드는 메모리 DB 를 그대로 둔다 */
const fresh = (): KernelEnv & { readonly store: Store & UpkeepStore } => ({ ...kernelEnv({ PATH: process.env.PATH }, "/"), store: memoryStore(emptyLedger()) });

/**
 * 세션을 여는 테스트의 환경. 녹화가 없는 임시 저장소라 열린 세션은 곧 「녹화가 없어요」로 멈추고, 여기서는 어느 고용한 에이전트의 세션이 섰는지만 본다.
 */
let root = "";
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES };

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-harmony-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_WORKSPACES", previous.workspaces], ["KERNEL_HOMES", previous.homes]] as const)
    {
        if (value === undefined)
        {
            delete process.env[name];
        }
        else
        {
            process.env[name] = value;
        }
    }
});

const sandboxed = (): KernelEnv => ({ ...kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root), store: memoryStore(emptyLedger()) });

const founded = async (env: KernelEnv): Promise<KernelConfig> =>
{
    const created = await createOrganization(env, OWNER, "새 조직", NOW);

    return kernelFor(created.kind === "created" ? created.tenant.id : "", { kind: "person", userId: OWNER.userId, role: "owner", name: OWNER.name } satisfies Principal, env);
};


describe("하모니의 고용", () =>
{
    it("조직이 처음 서면 하모니가 고용된다. 하모니가 없는 조직은 없다. 하모니는 환경을 적지 않아 그 턴의 실행 주체의 기본 환경으로 돈다", async () =>
    {
        const env = fresh();
        const config = await founded(env);
        const harmony = await harmonyOf(config);
        const agent = harmony === undefined ? undefined : await env.store.getAgent(config.tenantId, harmony.agentId ?? "");

        expect(harmony).toMatchObject({ name: "하모니", status: "active" });
        expect(harmony?.environmentId).toBeUndefined();
        expect(agent !== undefined && isHarmony(agent.config)).toBe(true);
    });

    it("foundTenant 를 다시 호출해도 하모니는 하나다", async () =>
    {
        const env = fresh();
        const config = await founded(env);

        await foundTenant(env, { id: config.tenantId, name: "새 조직" }, OWNER, NOW);

        expect((await env.store.listAgents(config.tenantId)).filter((agent) => isHarmony(agent.config))).toHaveLength(1);
        expect((await env.store.listAgentInstances(config.tenantId)).filter((instance) => instance.name === "하모니")).toHaveLength(1);
    });
});

describe("옛 조직의 하모니", () =>
{
    it("하모니가 없는 옛 조직은 서버가 뜰 때 맞춘다 — 그 전에 만든 조직에도 메인 봇이 있다", async () =>
    {
        const env = fresh();
        const old = "00000000-0000-4000-8000-0000000002b1";

        await env.store.ensureTenant({ id: old, name: "옛 조직" }, NOW.toISOString());
        await env.store.ensureMember(old, { userId: OWNER.userId, role: "owner", name: OWNER.name }, NOW.toISOString());

        await ensureHarmonyAndDefaultProjects(env, env.store, NOW);

        const config = kernelFor(old, { kind: "person", userId: OWNER.userId, role: "owner", name: OWNER.name }, env);

        expect((await harmonyOf(config))?.id ?? "").not.toBe("");
    });

    it("서버가 뜰 때의 맞추기와 사람의 길(프로젝트 열기)이 겹쳐도 하모니는 하나만 선다 — 맞추기를 기다리지 않아(2026-11-24) 둘이 함께 고용할 수 있다", async () =>
    {
        const env = fresh();
        const old = "00000000-0000-4000-8000-0000000002b2";
        const config = kernelFor(old, { kind: "person", userId: OWNER.userId, role: "owner", name: OWNER.name }, env);

        await env.store.ensureTenant({ id: old, name: "옛 조직" }, NOW.toISOString());
        await env.store.ensureMember(old, { userId: OWNER.userId, role: "owner", name: OWNER.name }, NOW.toISOString());

        await Promise.all([ensureHarmonyAndDefaultProjects(env, env.store, NOW), ensureHarmony(config, NOW), ensureHarmony(config, NOW)]);

        expect((await env.store.listAgents(old)).filter((agent) => isHarmony(agent.config))).toHaveLength(1);
        expect((await env.store.listAgentInstances(old)).filter((instance) => instance.name === "하모니")).toHaveLength(1);
    });

    it("옛 하모니의 지침이 운영이 정한 지금의 지침과 다르면 서버가 뜰 때 새 버전으로 맞추고, 같으면 버전을 늘리지 않는다 — 하모니는 운영이 정의해 조직이 고치지 못한다", async () =>
    {
        const env = fresh();
        const config = await founded(env);
        const agentId = (await harmonyOf(config))?.agentId ?? "";
        const current = await env.store.getAgent(config.tenantId, agentId);

        // 보드 지침을 더하기(2026-11-23) 전에 세운 하모니처럼 지난 지침을 둔다
        await env.store.updateAgent(config.tenantId, agentId, { ...(current?.config ?? blankConfig("하모니")), system: "지난 지침" }, NOW.toISOString());
        const stale = await env.store.getAgent(config.tenantId, agentId);

        await ensureHarmonyAndDefaultProjects(env, env.store, NOW);
        const synced = await env.store.getAgent(config.tenantId, agentId);

        expect(synced?.config.system).toBe(current?.config.system);
        expect(synced?.config.system).toContain("프로젝트는 보드 하나다");
        expect(synced?.version).toBe((stale?.version ?? 0) + 1);
        expect(synced !== undefined && isHarmony(synced.config)).toBe(true);

        await ensureHarmonyAndDefaultProjects(env, env.store, NOW);
        expect((await env.store.getAgent(config.tenantId, agentId))?.version).toBe(synced?.version);
    });
});

describe("조직은 하모니를 고치지 못한다", () =>
{
    it("하모니의 정의를 고치면 거절하고 버전이 늘지 않는다", async () =>
    {
        const config = await founded(fresh());
        const harmony = await harmonyOf(config);
        const agentId = harmony?.agentId ?? "";
        const before = await config.store.getAgent(config.tenantId, agentId);

        expect(await updateAgent(agentId, { ...blankConfig("하모니"), system: "다른 지침" }, undefined, config, NOW)).toBe("managed");
        expect((await config.store.getAgent(config.tenantId, agentId))?.version).toBe(before?.version);
    });

    it("하모니의 정의는 보관하지 못한다", async () =>
    {
        const config = await founded(fresh());
        const agentId = (await harmonyOf(config))?.agentId ?? "";

        expect(await archiveAgent(agentId, config, NOW)).toBe("managed");
        expect((await config.store.getAgent(config.tenantId, agentId))?.archived).toBe(false);
    });

    it("조직은 관리 표시를 붙인 정의를 만들거나 고치지 못한다. 붙이면 잠긴 정의를 흉내 낸다", async () =>
    {
        const config = await founded(fresh());
        const forged = { ...blankConfig("가짜"), metadata: { [MANAGED_KEY]: "harmony" } };
        const created = await createAgent(forged, config, NOW);
        const plain = await createAgent(blankConfig("리서처"), config, NOW);

        expect(created.config.metadata?.[MANAGED_KEY]).toBeUndefined();
        expect(await updateAgent(plain.id, forged, undefined, config, NOW)).toBe("forged");
    });

    it("하모니의 정의로는 에이전트를 더 고용하지 못한다", async () =>
    {
        const config = await founded(fresh());
        const harmony = await harmonyOf(config);

        expect(await hire(harmony?.agentId ?? "", { name: "하모니 2" }, config, NOW)).toBeUndefined();
        expect(await config.store.listAgentInstances(config.tenantId)).toHaveLength(1);
    });

    it("하모니는 일시 중지 · 보관하지 못하고 환경도 바꾸지 못한다 — 운영의 에이전트라 내부 줄(agent_instance)을 조직이 바꾸지 못한다", async () =>
    {
        const config = await founded(fresh());
        const id = (await harmonyOf(config))?.id ?? "";
        const environment = config.principal.kind === "person" ? await config.store.defaultEnvironment(config.tenantId, config.principal.userId) : undefined;

        expect(await setDeploymentStatus(id, "pause", config, NOW)).toBe("managed");
        expect(await setDeploymentStatus(id, "archive", config, NOW)).toBe("managed");
        expect(await setDeploymentEnvironment(id, environment?.id ?? "", config, NOW)).toBe("managed");
        expect((await harmonyOf(config))?.status).toBe("active");
    });
});

describe("기본 프로젝트의 하모니(2026-11-20)", () =>
{
    it("기본 프로젝트에 멘션 없이 남긴 말은 하모니의 채널 세션이 받는다 — 「전체」 팀 채널이 하던 일이다", async () =>
    {
        const config = await founded(sandboxed());
        const id = (await harmonyOf(config))?.id ?? "";
        const projectId = (await config.store.listProjects(config.tenantId)).find((project) => project.isDefault === true)?.id ?? "";
        const posted = await postToChannel({ kind: "project", projectId }, { text: "이번 주 공지를 정리해 줘" }, config, NOW);
        const session = await config.store.getSession(config.tenantId, posted.kind === "posted" ? (posted.sessionId ?? "") : "");

        expect(posted).toMatchObject({ kind: "posted", route: "coordinator" });
        expect(session).toMatchObject({ instanceId: id, header: { channel: { key: `project:${projectId}` } } });
    });
});

describe("조직은 하모니를 실행하는 길을 열지 못한다", () =>
{
    it("하모니는 지금 실행을 커널에서 managed 로 거절한다(창구 밖의 길도 같다, 2026-11-19. 프로젝트에 더하지 못해 트리거도 없다)", async () =>
    {
        const config = await founded(fresh());
        const id = (await harmonyOf(config))?.id ?? "";

        expect(await runDeployment(id, config, NOW)).toBe("managed");
    });
});

describe("하모니는 DM 에서만 일한다", () =>
{
    it("하모니는 프로젝트에 초대하지 못하고, 프로젝트는 초대 없이 하모니가 코디네이터로 맡는다", async () =>
    {
        const config = await founded(fresh());
        const id = (await harmonyOf(config))?.id ?? "";

        expect(await inviteToProject("없는-프로젝트", { type: "instance", instanceId: id }, config, NOW)).toBe("managed");
        // ⚠ 프로젝트는 손님으로 초대하지 않아도 하모니가 코디네이터로 맡는다(2026-11-17). 코디네이터를 따로 넘기면 하모니여도 열지 않는다
        expect(await openProject({ name: "공지" }, config, NOW)).toMatchObject({ kind: "opened", project: { coordinator: { type: "instance", instanceId: id } } });
        expect(await openProject({ name: "공지", coordinator: { type: "instance", instanceId: id } }, config, NOW)).toEqual({ kind: "coordinator_fixed" });
    });
});
