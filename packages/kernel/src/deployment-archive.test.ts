import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { localConfig, type KernelConfig } from "./config";
import { setProjectCoordinator } from "./projects";
import { forgetSessions } from "./registry";
import { addTeamMember, setTeamLead } from "./teams";
import { hireInLedger, ledTeamInLedger, projectInLedger } from "./testing/fixtures";
import { setDeploymentStatus } from "./wake";

/**
 * 코디네이터를 맡은 배포는 보관하지 못한다(2026-11-06, 사람의 결정). 판정은 도메인의 `archiveVerdict` 이고, 커널은 그 배포가 맡은 채널을
 * 이름과 함께 돌려준다. 코디네이터를 다른 에이전트로 바꾸면 보관할 수 있다.
 */
let root = "";
let config: KernelConfig;
const previous = process.env.KERNEL_WORKSPACES;

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-archive-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    if (previous === undefined)
    {
        delete process.env.KERNEL_WORKSPACES;
    }
    else
    {
        process.env.KERNEL_WORKSPACES = previous;
    }
});

describe("코디네이터인 배포의 보관", () =>
{
    it("팀 코디네이터이면서 그 팀이 연 프로젝트의 코디네이터인 배포는 보관하지 않고, 맡은 팀과 프로젝트를 이름과 함께 돌려준다", async () =>
    {
        const project = await projectInLedger("가을 캠페인", config);
        const lead = project.coordinator.instanceId;

        expect(await setDeploymentStatus(lead, "archive", config)).toEqual({
            kind: "coordinating",
            channels: [
                { scope: { kind: "team", teamId: project.originTeamId }, name: "가을 캠페인 팀" },
                { scope: { kind: "project", projectId: project.id }, name: "가을 캠페인" },
            ],
            hidden: 0,
        });
        expect((await config.store.getInstance(config.tenantId, lead))?.status).toBe("active");
    });

    it("코디네이터를 다른 에이전트로 바꾸면 보관할 수 있고, 일시 중지는 코디네이터여도 막지 않는다", async () =>
    {
        const { teamId, leadId } = await ledTeamInLedger(config, "마케팅");
        const project = await projectInLedger("겨울 캠페인", config);
        const next = await hireInLedger(config, "다음 코디네이터");

        expect(await setDeploymentStatus(leadId, "pause", config)).toMatchObject({ status: "paused" });

        await addTeamMember(teamId, { type: "instance", instanceId: next }, config);
        await setTeamLead(teamId, next, config);

        expect(await setDeploymentStatus(leadId, "archive", config)).toMatchObject({ status: "archived" });

        const old = project.coordinator.instanceId;
        const origin = project.originTeamId ?? "";
        const originLead = await hireInLedger(config, "프로젝트 다음 코디네이터");

        await addTeamMember(origin, { type: "instance", instanceId: originLead }, config);
        await setTeamLead(origin, originLead, config);

        expect(await setDeploymentStatus(old, "archive", config)).toMatchObject({ kind: "coordinating", channels: [{ scope: { kind: "project", projectId: project.id } }] });
        expect(await setProjectCoordinator(project.id, { type: "instance", instanceId: originLead }, config)).toMatchObject({ coordinator: { instanceId: originLead } });
        expect(await setDeploymentStatus(old, "archive", config)).toMatchObject({ status: "archived" });
    });
});
