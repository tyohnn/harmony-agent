import { Schema } from "effect";
import { beforeAll, describe, expect, it } from "vitest";

import { readConfig } from "../config";
import { openProject } from "../projects";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { hireInLedger, sessionInLedger } from "../testing/fixtures";
import { SYSTEM_TOOLS } from "./index";
import { defineTool } from "./registry";
import { systemTurn } from "./turn";

/**
 * 실물 차례 하나에 붙일 시스템 도구. 배포가 연 세션에만 `os` 서버를 붙이고, 읽기만 하는 도구만 묻지 않는다.
 *
 * 마케팅팀: 팀장 에이전트 · 카피 에이전트. 가을 캠페인의 진행 담당은 팀장이다.
 */
const config = readConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });
const cast = { lead: "", copy: "" };

const summary = defineTool({
    name: "summary.update",
    description: "채널 요약을 고쳐 쓴다",
    input: Schema.Struct({ text: Schema.String }),
    access: "coordinator",
    readOnly: false,
    run: async () => ({ ok: true, data: {} }),
});

beforeAll(async () =>
{
    const team = await createTeam("마케팅", config);
    const teamId = team?.id ?? "";

    cast.lead = await hireInLedger(config, "마케팅 팀장");
    cast.copy = await hireInLedger(config, "카피");
    await addTeamMember(teamId, { type: "instance", instanceId: cast.lead }, config);
    await addTeamMember(teamId, { type: "instance", instanceId: cast.copy }, config);
    await setTeamLead(teamId, cast.lead, config);
    await openProject({ name: "가을 캠페인", teamIds: [], originTeamId: teamId }, config);
});

describe("실물 차례의 시스템 도구", () =>
{
    it("배포가 연 세션에는 os 서버가 붙고, 읽기만 하는 도구(목록 · 읽기 · 내력)만 묻지 않는다", async () =>
    {
        const turn = await systemTurn(await sessionInLedger(config, cast.copy), cast.copy, config);

        expect(Object.keys(turn?.servers ?? {})).toEqual(["os"]);
        expect(turn?.servers.os?.type).toBe("sdk");
        expect(turn?.tools).toEqual(["mcp__os__drive_list", "mcp__os__drive_read", "mcp__os__drive_write", "mcp__os__drive_history"]);
        expect(turn?.allowedTools).toEqual(["mcp__os__drive_list", "mcp__os__drive_read", "mcp__os__drive_history"]);
    });

    it("배포 없이 연 세션에는 시스템 도구를 붙이지 않는다", async () =>
    {
        expect(await systemTurn(await sessionInLedger(config), undefined, config)).toBeUndefined();
    });

    it("코디네이터만 쓰는 도구는 팀장이나 진행 담당인 배포의 세션에만 붙는다", async () =>
    {
        const tools = [...SYSTEM_TOOLS, summary];
        const lead = await systemTurn(await sessionInLedger(config, cast.lead), cast.lead, config, tools);
        const copy = await systemTurn(await sessionInLedger(config, cast.copy), cast.copy, config, tools);

        expect(lead?.tools).toContain("mcp__os__summary_update");
        expect(copy?.tools).not.toContain("mcp__os__summary_update");
    });
});
