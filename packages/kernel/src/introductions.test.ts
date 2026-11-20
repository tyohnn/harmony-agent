import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import { channelFeed } from "./channels";
import { localConfig, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { introduceMembers } from "./introductions";
import { forgetSessions } from "./registry";
import { addTeamMember, createTeam, setTeamLead } from "./teams";

/**
 * 넣은 팀원의 소개. 팀 채널 본문에 그 고용한 에이전트가 쓴 메시지로 서고, 받는 이를 선택하지 않아 세션이 열리지 않는다.
 */
let root = "";
let config: KernelConfig;
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES };
const NOW = new Date("2026-11-05T06:00:00.000Z");

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-introductions-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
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

const deploy = async (name: string): Promise<string> =>
{
    const agent = await createAgent(blankConfig(name), config);

    return (await hire(agent.id, { name }, config))?.id ?? "";
};

describe("넣은 팀원의 소개", () =>
{
    it("소개는 팀 채널 본문에 그 고용한 에이전트가 쓴 메시지로 차례대로 서고, 팀장이 있어도 스레드의 세션을 열지 않는다", async () =>
    {
        const team = await createTeam("소개 팀", config);
        const teamId = team?.id ?? "";
        const planner = await deploy("콘텐츠 기획자");
        const writer = await deploy("작성자");

        await addTeamMember(teamId, { type: "instance", instanceId: planner }, config);
        await addTeamMember(teamId, { type: "instance", instanceId: writer }, config);
        await setTeamLead(teamId, planner, config);

        const introduced = await introduceMembers(teamId, [
            { instanceId: planner, text: "안녕하세요, 콘텐츠 기획자예요." },
            { instanceId: writer, text: "안녕하세요, 작성자예요." },
        ], config, NOW);
        const feed = await channelFeed({ kind: "team", teamId }, config);

        expect(introduced).toMatchObject({ kind: "introduced", ids: [expect.any(String), expect.any(String)] });
        expect(feed?.posts.map((post) => [post.author, post.text, post.threads.length])).toEqual([
            [{ type: "instance", name: "콘텐츠 기획자" }, "안녕하세요, 콘텐츠 기획자예요.", 0],
            [{ type: "instance", name: "작성자" }, "안녕하세요, 작성자예요.", 0],
        ]);
        expect(await config.store.listSessions(config.tenantId, { threadIds: introduced.kind === "introduced" ? introduced.ids : [] })).toEqual([]);
    });

    it("팀원이 아닌 고용한 에이전트가 하나라도 있거나 글이 비면 아무것도 올리지 않고, 없는 팀이면 없다고 답한다", async () =>
    {
        const team = await createTeam("빈 소개 팀", config);
        const teamId = team?.id ?? "";
        const member = await deploy("리서처");
        const stranger = await deploy("다른 팀의 분석가");

        await addTeamMember(teamId, { type: "instance", instanceId: member }, config);

        expect(await introduceMembers(teamId, [{ instanceId: member, text: "안녕하세요." }, { instanceId: stranger, text: "안녕하세요." }], config, NOW)).toEqual({ kind: "outside", instanceId: stranger });
        expect(await introduceMembers(teamId, [{ instanceId: member, text: "  " }], config, NOW)).toEqual({ kind: "invalid" });
        expect((await channelFeed({ kind: "team", teamId }, config))?.posts).toEqual([]);
        expect(await introduceMembers("00000000-0000-4000-8000-000000000999", [], config, NOW)).toEqual({ kind: "missing" });
    });
});
