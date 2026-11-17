import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, emptyLedger, isHarmony, MANAGED_KEY, memoryStore, type Principal, type Team } from "@os-playground/agents";

import { postToChannel } from "./channels";
import { kernelEnv, kernelFor, type KernelConfig, type KernelEnv } from "./config";
import { setDeploymentEnvironment } from "./environments";
import { ensureHarmonies, harmonyOf } from "./harmony";
import { archiveAgent, createAgent, hire, updateAgent } from "./instances";
import { createOrganization, foundTenant } from "./organizations";
import { inviteToProject, openProject } from "./projects";
import { forgetSessions } from "./registry";
import { addTeamMember, createTeam, memberRemovals, removeTeamMember, setTeamLead } from "./teams";
import { hireInLedger } from "./testing/fixtures";
import { hookSecret, runDeployment, setDeploymentStatus, setHookTarget } from "./wake";
import { subscribeAppEvents } from "./app-events";

/**
 * 하모니(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 * 조직이 처음 설 때 고용되고, 조직은 그 정의와 배포를 고치지 못하며, 하모니는 DM 에서만 일한다.
 */
const NOW = new Date("2026-11-08T09:00:00.000Z");
const OWNER = { userId: "00000000-0000-4000-8000-0000000002a1", name: "주인" };

const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

afterEach(() => errors.mockClear());

const fresh = (): KernelEnv => ({ ...kernelEnv({ PATH: process.env.PATH }, "/"), store: memoryStore(emptyLedger()) });

/**
 * 세션을 여는 테스트의 환경. 녹화가 없는 임시 저장소라 열린 세션은 곧 「녹화가 없어요」로 멈추고, 여기서는 어느 배포의 세션이 섰는지만 본다.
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

const everyoneOf = async (config: KernelConfig): Promise<Team | undefined> => (await config.store.listTeams(config.tenantId)).find((team) => team.everyone === true);

describe("하모니의 고용", () =>
{
    it("조직이 처음 서면 하모니가 기본 환경으로 고용된다. 하모니가 없는 조직은 없다", async () =>
    {
        const env = fresh();
        const config = await founded(env);
        const harmony = await harmonyOf(config);
        const environment = await env.store.defaultEnvironment(config.tenantId);
        const agent = harmony === undefined ? undefined : await env.store.getAgent(config.tenantId, harmony.agentId);

        expect(harmony).toMatchObject({ name: "하모니", status: "active", environmentId: environment?.id });
        expect(agent !== undefined && isHarmony(agent.config)).toBe(true);
    });

    it("조직이 처음 서면 하모니가 「전체」 팀의 팀원이자 팀 코디네이터다 — 사람만 있는 첫 채널에도 답할 이가 있다", async () =>
    {
        const config = await founded(fresh());
        const id = (await harmonyOf(config))?.id ?? "";
        const everyone = await everyoneOf(config);

        expect(id).not.toBe("");
        expect(everyone?.members).toContainEqual(expect.objectContaining({ type: "instance", instanceId: id }));
        expect(everyone?.leadInstanceId).toBe(id);
    });

    it("foundTenant 를 다시 호출해도 하모니는 「전체」 팀에 한 번만 서고 코디네이터도 그대로다", async () =>
    {
        const env = fresh();
        const config = await founded(env);
        const id = (await harmonyOf(config))?.id ?? "";

        await foundTenant(env, { id: config.tenantId, name: "새 조직" }, OWNER, NOW);

        const everyone = await everyoneOf(config);

        expect((await env.store.listAgents(config.tenantId)).filter((agent) => isHarmony(agent.config))).toHaveLength(1);
        expect((await env.store.listInstances(config.tenantId)).filter((instance) => instance.name === "하모니")).toHaveLength(1);
        expect(everyone?.members.filter((member) => member.type === "instance" && member.instanceId === id)).toHaveLength(1);
        expect(everyone?.leadInstanceId).toBe(id);
    });
});

describe("옛 조직의 하모니", () =>
{
    it("하모니가 없거나 「전체」 팀에 없는 옛 조직은 서버가 뜰 때 맞춘다 — 그 전에 만든 조직에도 메인 봇이 있다", async () =>
    {
        const env = fresh();
        const old = "00000000-0000-4000-8000-0000000002b1";
        const founded2 = await founded(env);
        const seated = await everyoneOf(founded2);
        const harmonyId = (await harmonyOf(founded2))?.id ?? "";

        await env.store.ensureTenant({ id: old, name: "옛 조직" }, NOW.toISOString());
        await env.store.ensureMember(old, { userId: OWNER.userId, role: "owner", name: OWNER.name }, NOW.toISOString());
        await env.store.removeTeamMember(founded2.tenantId, seated?.id ?? "", { type: "instance", instanceId: harmonyId });

        await ensureHarmonies(env, NOW);

        for (const tenantId of [old, founded2.tenantId])
        {
            const config = kernelFor(tenantId, { kind: "person", userId: OWNER.userId, role: "owner", name: OWNER.name }, env);
            const id = (await harmonyOf(config))?.id ?? "";
            const everyone = await everyoneOf(config);

            expect(id).not.toBe("");
            expect(everyone?.members).toContainEqual(expect.objectContaining({ type: "instance", instanceId: id }));
            expect(everyone?.leadInstanceId).toBe(id);
        }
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

    it("하모니의 정의로는 배포를 더 만들지 못한다", async () =>
    {
        const config = await founded(fresh());
        const harmony = await harmonyOf(config);

        expect(await hire(harmony?.agentId ?? "", { name: "하모니 2" }, config, NOW)).toBeUndefined();
        expect(await config.store.listInstances(config.tenantId)).toHaveLength(1);
    });

    it("하모니의 배포는 일시 중지 · 보관하지 못하고 환경과 웹훅 설정도 바꾸지 못한다", async () =>
    {
        const config = await founded(fresh());
        const id = (await harmonyOf(config))?.id ?? "";
        const environment = await config.store.defaultEnvironment(config.tenantId);

        expect(await setDeploymentStatus(id, "pause", config, NOW)).toBe("managed");
        expect(await setDeploymentStatus(id, "archive", config, NOW)).toBe("managed");
        expect(await setHookTarget(id, "latest_session", config, NOW)).toBe("managed");
        expect(await setDeploymentEnvironment(id, environment?.id ?? "", config, NOW)).toBe("managed");
        expect((await harmonyOf(config))?.status).toBe("active");
    });
});

describe("「전체」 팀의 하모니", () =>
{
    it("「전체」 팀에서 하모니를 빼거나, 코디네이터를 다른 배포로 바꾸거나 비우면 managed 로 거절한다 — 「전체」의 코디네이터는 운영이 정한다", async () =>
    {
        const config = await founded(fresh());
        const id = (await harmonyOf(config))?.id ?? "";
        const everyone = await everyoneOf(config);
        const other = await hireInLedger(config, "리서처");

        await config.store.addTeamMember(config.tenantId, everyone?.id ?? "", { type: "instance", instanceId: other }, NOW.toISOString());

        expect(await removeTeamMember(everyone?.id ?? "", { type: "instance", instanceId: id }, config)).toEqual({ kind: "managed" });
        expect(await setTeamLead(everyone?.id ?? "", other, config)).toBe("managed");
        expect(await setTeamLead(everyone?.id ?? "", null, config)).toBe("managed");
        expect(await everyoneOf(config)).toMatchObject({ leadInstanceId: id });
        expect((await everyoneOf(config))?.members).toContainEqual(expect.objectContaining({ type: "instance", instanceId: id }));
    });

    it("팀원 화면의 「팀에서 제거하기」는 제거하기와 같은 답이다. 「전체」의 사람과 하모니는 뺄 수 없고 다른 배포는 뺀다", async () =>
    {
        const config = await founded(fresh());
        const id = (await harmonyOf(config))?.id ?? "";
        const other = await hireInLedger(config, "리서처");

        await config.store.addTeamMember(config.tenantId, (await everyoneOf(config))?.id ?? "", { type: "instance", instanceId: other }, NOW.toISOString());

        const everyone = await everyoneOf(config);

        if (everyone === undefined)
        {
            throw new Error("「전체」 팀이 없어요");
        }

        const removals = await memberRemovals(everyone, config);
        const removableOf = (match: (member: Team["members"][number]) => boolean): boolean | undefined => removals[everyone.members.findIndex(match)];

        expect(removableOf((member) => member.type === "instance" && member.instanceId === id)).toBe(false);
        expect(removableOf((member) => member.type === "user")).toBe(false);
        expect(removableOf((member) => member.type === "instance" && member.instanceId === other)).toBe(true);
    });

    it("「전체」 채널에 멘션 없이 남긴 말은 하모니의 채널 세션이 받는다", async () =>
    {
        const config = await founded(sandboxed());
        const id = (await harmonyOf(config))?.id ?? "";
        const teamId = (await everyoneOf(config))?.id ?? "";
        const posted = await postToChannel({ kind: "team", teamId }, { text: "이번 주 공지를 정리해 줘" }, config, NOW);
        const session = await config.store.getSession(config.tenantId, posted.kind === "posted" ? (posted.sessionId ?? "") : "");

        expect(posted).toMatchObject({ kind: "posted", route: "coordinator" });
        expect(session).toMatchObject({ instanceId: id, header: { channel: { key: `team:${teamId}` } } });
    });
});

describe("조직은 하모니를 실행하는 길을 열지 못한다", () =>
{
    it("하모니의 웹훅 비밀 · 앱 이벤트 구독을 거절하고, 초기 메시지가 없어 지금 실행도 서지 않는다", async () =>
    {
        const config = await founded(fresh());
        const id = (await harmonyOf(config))?.id ?? "";

        expect(await hookSecret(id, { rotate: false }, config, NOW)).toBe("managed");
        expect(await config.store.getHookSecret(config.tenantId, id)).toBeUndefined();
        expect(await subscribeAppEvents("sample-todo", id, ["card.added"], config, NOW)).toEqual({ ok: false, reason: "managed" });
        expect(await runDeployment(id, config, NOW)).toBeUndefined();
    });
});

describe("하모니는 DM 에서만 일한다", () =>
{
    it("하모니는 「전체」 밖의 팀원으로 더하거나 프로젝트에 초대하지 못하고, 프로젝트는 초대 없이 하모니가 코디네이터로 맡는다", async () =>
    {
        const config = await founded(fresh());
        const id = (await harmonyOf(config))?.id ?? "";
        const team = await createTeam("마케팅", config, NOW);
        const everyone = await everyoneOf(config);

        expect(await addTeamMember(everyone?.id ?? "", { type: "instance", instanceId: id }, config, NOW)).toMatchObject({ id: everyone?.id, leadInstanceId: id });

        expect(await addTeamMember(team?.id ?? "", { type: "instance", instanceId: id }, config, NOW)).toBe("managed");
        expect((await config.store.listTeams(config.tenantId)).find((each) => each.id === team?.id)?.members).not.toContainEqual({ type: "instance", instanceId: id });
        expect(await inviteToProject("없는-프로젝트", { type: "instance", instanceId: id }, config, NOW)).toBe("managed");
        // ⚠ 프로젝트는 손님으로 초대하지 않아도 하모니가 코디네이터로 맡는다(2026-11-17). 코디네이터를 따로 넘기면 하모니여도 열지 않는다
        expect(await openProject({ name: "공지", teamIds: [], originTeamId: everyone?.id ?? "" }, config, NOW)).toMatchObject({ kind: "opened", project: { coordinator: { type: "instance", instanceId: id } } });
        expect(await openProject({ name: "공지", teamIds: [], originTeamId: everyone?.id ?? "", coordinator: { type: "instance", instanceId: id } }, config, NOW)).toEqual({ kind: "coordinator_fixed" });
    });
});
