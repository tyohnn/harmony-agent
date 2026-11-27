import { Schema } from "effect";
import { beforeAll, describe, expect, it } from "vitest";

import { localConfig } from "../config";
import { hireInLedger, ledProjectInLedger, sessionInLedger } from "../testing/fixtures";
import type { ToolCalled } from "../replay";
import { defineTool, sdkToolName, type SystemTool } from "./registry";
import { replayedTools, systemTurn } from "./turn";

/**
 * 실물 턴 하나에 붙일 시스템 도구. 고용한 에이전트가 연 세션에만 `os` 서버를 붙이고, 읽기만 하는 도구만 묻지 않는다.
 *
 * 가을 캠페인: 팀장 에이전트(코디네이터) · 카피 에이전트.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });
const cast = { lead: "", copy: "" };

beforeAll(async () =>
{
    cast.lead = await hireInLedger(config, "마케팅 팀장");
    cast.copy = await hireInLedger(config, "카피");
    await ledProjectInLedger(config, "가을 캠페인", { coordinator: cast.lead, invitees: [cast.copy] });
});

describe("실물 턴의 시스템 도구", () =>
{
    it("고용한 에이전트가 연 세션에는 os 서버가 붙고(코디네이터에게 전하기 · 메모리 · 작업 · 재실행 · 스킬 제안 · 워크플로 검사 도구를 함께), 읽기만 하는 도구(드라이브의 목록 · 읽기 · 내력, 채널 읽기 · 찾기, 메모리 보기 · 목록 · 찾기, 보드 읽기, 예약 보기, 워크플로 검사)만 묻지 않는다", async () =>
    {
        const turn = await systemTurn(await sessionInLedger(config, cast.copy), cast.copy, config);

        expect(turn?.linked).toEqual(["os"]);
        await turn?.release();
        expect(turn?.tools).toEqual([
            "mcp__os__drive_list",
            "mcp__os__drive_read",
            "mcp__os__drive_write",
            "mcp__os__drive_history",
            "mcp__os__project_read",
            "mcp__os__project_search",
            "mcp__os__coordinator_send",
            "mcp__os__memory_view",
            "mcp__os__memory_list",
            "mcp__os__memory_search",
            "mcp__os__memory_create",
            "mcp__os__memory_str_replace",
            "mcp__os__memory_insert",
            "mcp__os__memory_delete",
            "mcp__os__memory_rename",
            "mcp__os__task_list",
            "mcp__os__task_create",
            "mcp__os__task_claim",
            "mcp__os__task_release",
            "mcp__os__task_block",
            "mcp__os__task_unblock",
            "mcp__os__task_complete",
            "mcp__os__task_fail",
            "mcp__os__task_cancel",
            "mcp__os__task_reopen",
            "mcp__os__wake_schedule",
            "mcp__os__wake_list",
            "mcp__os__wake_cancel",
            "mcp__os__skill_propose",
            "mcp__os__workflow_check",
            "mcp__os__workflow_deploy",
            "mcp__os__workflow_list",
            "mcp__os__workflow_get",
            "mcp__os__workflow_run",
            "mcp__os__workflow_runs",
            "mcp__os__workflow_pause",
            "mcp__os__workflow_resume",
            "mcp__os__workflow_approve",
            "mcp__os__workflow_signal",
            "mcp__os__workflow_webhook",
        ]);
        expect(turn?.allowedTools).toEqual(["mcp__os__drive_list", "mcp__os__drive_read", "mcp__os__drive_history", "mcp__os__project_read", "mcp__os__project_search", "mcp__os__memory_view", "mcp__os__memory_list", "mcp__os__memory_search", "mcp__os__task_list", "mcp__os__wake_list", "mcp__os__workflow_check", "mcp__os__workflow_list", "mcp__os__workflow_get", "mcp__os__workflow_runs", "mcp__os__workflow_webhook"]);
    });

    it("고용한 에이전트 없이 연 세션에는 시스템 도구를 붙이지 않는다", async () =>
    {
        expect(await systemTurn(await sessionInLedger(config), undefined, config)).toBeUndefined();
    });

    it("재생에서는 replays 를 켠 도구만 녹화의 입력으로 지금의 세션의 자격으로 처리기를 다시 호출하고, 그 도구를 받지 않는 고용한 에이전트 · 고용한 에이전트 없는 세션에는 호출하지 않는다", async () =>
    {
        const calls: Array<[string, unknown, string]> = [];
        const tool = (name: string, access: "deployment" | "coordinator", replays: boolean): SystemTool => defineTool({
            name,
            description: name,
            input: Schema.Struct({ title: Schema.String }),
            access,
            readOnly: false,
            replays,
            run: async (input, caller) =>
            {
                calls.push([name, input, caller.sessionId]);

                return { ok: true, data: {} };
            },
        });
        const tools = [tool("note.write", "deployment", false), tool("note.report", "coordinator", true)];
        const called = (name: string): ToolCalled => ({ kind: "tool.called", toolUseId: name, name: sdkToolName(name), input: { title: "녹화의 입력" } });
        const leadSession = await sessionInLedger(config, cast.lead);
        const lead = await replayedTools(leadSession, cast.lead, config, tools);

        await lead?.(called("note.write"));
        await lead?.(called("note.report"));

        expect(calls).toEqual([["note.report", { title: "녹화의 입력" }, leadSession]]);
        expect(await replayedTools(await sessionInLedger(config, cast.copy), cast.copy, config, tools)).toBeUndefined();
        expect(await replayedTools(await sessionInLedger(config), undefined, config, tools)).toBeUndefined();
    });

    it("코디네이터만 쓰는 도구(스레드에 전하기)는 프로젝트의 코디네이터인 고용한 에이전트의 세션에만 붙고, 묻지 않는 도구에는 들지 않는다. 스레드 열기는 채널 세션에만 붙는다(2026-11-11)", async () =>
    {
        const lead = await systemTurn(await sessionInLedger(config, cast.lead), cast.lead, config);
        const copy = await systemTurn(await sessionInLedger(config, cast.copy), cast.copy, config);
        const coordinatorOnly = ["mcp__os__thread_send"];

        expect(lead?.tools.filter((name) => coordinatorOnly.includes(name))).toEqual(coordinatorOnly);
        expect(lead?.allowedTools.filter((name) => coordinatorOnly.includes(name))).toEqual([]);
        expect(copy?.tools.filter((name) => coordinatorOnly.includes(name))).toEqual([]);
        expect(lead?.tools).not.toContain("mcp__os__thread_open");
    });
});
