import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { createAgent, hire } from "../instances";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { agentList } from "./agents";

/**
 * 코디네이터가 호출할 수 있는 에이전트 나열(`agent.list`, 2026-11-06). 마케팅팀: 팀장(코디네이터) · 카피(설명이 있는 에이전트 정의).
 */
let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "" };
let teamKey = "";

beforeAll(async () =>
{
    temp = tempRoot("kernel-agent-list-");
    config = temp.config;
    cast.lead = (await hire((await createAgent(blankConfig("팀장"), config)).id, { name: "팀장" }, config))?.id ?? "";
    cast.copy = (await hire((await createAgent({ ...blankConfig("카피"), description: "광고 문구를 쓴다" }, config)).id, { name: "카피" }, config))?.id ?? "";

    const team = await createTeam("마케팅", config);

    for (const member of [cast.lead, cast.copy])
    {
        await addTeamMember(team?.id ?? "", { type: "instance", instanceId: member }, config);
    }

    await setTeamLead(team?.id ?? "", cast.lead, config);
    teamKey = `team:${team?.id ?? ""}`;
});

afterAll(() => temp.cleanup());

describe("호출할 수 있는 에이전트 나열(agent.list)", () =>
{
    it("코디네이터가 호출하면 코디네이터인 채널마다 구성원의 이름 · 번호 · 상태 · 정의의 설명을 돌려준다", async () =>
    {
        const outcome = await agentList.call({}, { sessionId: await sessionInLedger(config, cast.lead), instanceId: cast.lead }, config);

        expect(outcome).toEqual({
            ok: true,
            data: {
                channels: [{
                    channel: teamKey,
                    name: "마케팅",
                    members: [
                        { name: "팀장", instanceId: cast.lead, status: "active", coordinator: true },
                        { name: "카피", instanceId: cast.copy, status: "active", description: "광고 문구를 쓴다" },
                    ],
                }],
            },
        });
    });

    it("코디네이터가 아니면 해요체로 거절하고, 읽기만 하는 코디네이터의 도구다", async () =>
    {
        const outcome = await agentList.call({ channel: teamKey }, { sessionId: await sessionInLedger(config, cast.copy), instanceId: cast.copy }, config);

        expect(outcome.ok).toBe(false);
        expect([agentList.access, agentList.readOnly]).toEqual(["coordinator", true]);
    });
});
