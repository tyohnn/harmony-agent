import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { blankConfig, memoryStore } from "@os-playground/agents";

import { localConfig, type KernelConfig } from "./config";
import { archiveAgent, createAgent, hire, listAgents, listInstances, updateAgent } from "./instances";
import { forgetSessions } from "./registry";
import { startInstanceSession } from "./turns";
import { deploymentRuns, runDeployment, setDeploymentStatus, tick } from "./wake";

/**
 * 에이전트(정의)의 보관(2026-11-08). 보관한 정의는 읽기만 한다: 고치지 못하고, 새 배포를 고용하지 못하며, 그 정의의 배포는 새 세션을 열지 못한다.
 * 보관이 배포의 상태를 바꾸지는 않는다. 일정이 실행한 실행이 실패하면서 그 오류를 이유로 배포가 스스로 멈춘다.
 */
let root = "";
let base: KernelConfig;
let config: KernelConfig;
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES };

const HIRED = new Date("2026-11-04T00:00:00.000Z");
const NINE = new Date("2026-11-05T00:00:12.000Z");
const SCHEDULE = { type: "cron", expression: "0 9 * * *", timezone: "Asia/Seoul" } as const;

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-agent-archive-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));
    base = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
});

// ⚠ 일정은 테넌트의 모든 배포를 실행하므로 테스트마다 DB 를 새로 둔다
beforeEach(() =>
{
    config = { ...base, store: memoryStore() };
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

const deployed = async (): Promise<{ readonly agentId: string; readonly deploymentId: string }> =>
{
    const agent = await createAgent(blankConfig("정리"), config, HIRED);
    const deployment = await hire(agent.id, { name: "아침 정리", initialMessage: "오늘 할 일을 정리해 줘", schedule: SCHEDULE }, config, HIRED);

    return { agentId: agent.id, deploymentId: deployment?.id ?? "" };
};

describe("에이전트 보관", () =>
{
    it("보관하면 목록에 보관됨으로 남고, 다시 보관해도 그대로이며, 없는 정의는 보관하지 못한다", async () =>
    {
        const { agentId } = await deployed();

        expect(await archiveAgent(agentId, config, HIRED)).toMatchObject({ archived: true });
        expect(await archiveAgent(agentId, config, new Date("2026-11-05T00:00:00.000Z"))).toMatchObject({ archived: true, updatedAt: HIRED.toISOString() });
        expect((await listAgents(config)).find((row) => row.id === agentId)).toMatchObject({ archived: true });
        expect(await archiveAgent("00000000-0000-4000-8000-000000000000", config, HIRED)).toBeUndefined();
    });

    it("보관한 정의는 고치지 못하고, 새 배포를 고용하지도 못한다", async () =>
    {
        const { agentId } = await deployed();

        await archiveAgent(agentId, config, HIRED);

        expect(await updateAgent(agentId, { ...blankConfig("정리"), system: "고침" }, undefined, config, HIRED)).toBe("archived");
        expect(await hire(agentId, { name: "새 배포", initialMessage: "안녕" }, config, HIRED)).toBeUndefined();
    });

    it("보관해도 배포는 그대로 서 있고, 배포를 보관하거나 일시 중지하는 것도 막지 않는다", async () =>
    {
        const { agentId, deploymentId } = await deployed();

        await archiveAgent(agentId, config, HIRED);

        expect((await listInstances(config, agentId)).map((row) => [row.id, row.status])).toEqual([[deploymentId, "active"]]);
        expect(await setDeploymentStatus(deploymentId, "pause", config, HIRED)).toMatchObject({ status: "paused" });
        expect(await setDeploymentStatus(deploymentId, "archive", config, HIRED)).toMatchObject({ status: "archived" });
    });

    it("보관한 정의의 배포는 새 세션을 열지 못한다", async () =>
    {
        const { agentId, deploymentId } = await deployed();

        await archiveAgent(agentId, config, HIRED);

        expect(await startInstanceSession(deploymentId, { text: "안녕" }, config)).toBeUndefined();
    });

    it("보관한 정의의 배포를 지금 실행하면 세션 없이 실패한 실행만 남고, 배포는 멈추지 않는다", async () =>
    {
        const { agentId, deploymentId } = await deployed();

        await archiveAgent(agentId, config, HIRED);

        expect(await runDeployment(deploymentId, config, NINE)).toBeUndefined();
        expect(await deploymentRuns(deploymentId, config)).toMatchObject([{ trigger: "manual", status: "failed", error: { type: "agent_archived_error" } }]);
        expect(await config.store.getInstance(config.tenantId, deploymentId)).toMatchObject({ status: "active" });
    });

    it("보관한 정의의 배포를 일정이 실행하면 실패한 실행을 남기고 그 오류를 이유로 배포가 멈춘다", async () =>
    {
        const { agentId, deploymentId } = await deployed();

        await archiveAgent(agentId, config, HIRED);

        const [run] = (await tick(config, NINE)).filter((item) => item.deploymentId === deploymentId);

        expect(run).toMatchObject({ trigger: "schedule", status: "failed", error: { type: "agent_archived_error" } });
        expect(await config.store.getInstance(config.tenantId, deploymentId)).toMatchObject({ status: "paused", pausedReason: { type: "error", error: { type: "agent_archived_error" } } });
    });
});
