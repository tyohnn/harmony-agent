import { describe, expect, it } from "vitest";

import { SYSTEM_TOOLS } from "./index";
import { catalogIssues, sdkToolName } from "./registry";

describe("시스템 도구 모두", () =>
{
    it("장부의 도구는 이름의 규칙을 지키고 MCP 이름이 겹치지 않는다", () =>
    {
        expect(catalogIssues(SYSTEM_TOOLS)).toEqual([]);
    });

    it("모델에게는 os 서버의 드라이브 도구 넷 · 채널 도구 셋 · 에이전트 나열 하나 · 말 전하기 둘 · 스레드 끝내기 하나 · DM 의 스레드 열기 하나 · 메모리 일곱(보기 · 찾기 · 쓰기 다섯) · 계획 둘 · 다시 깨우기 셋 · 스킬 제안 하나 · 사람의 브라우저 다섯으로 보인다", () =>
    {
        expect(SYSTEM_TOOLS.map((tool) => sdkToolName(tool.name))).toEqual([
            "mcp__os__drive_list",
            "mcp__os__drive_read",
            "mcp__os__drive_write",
            "mcp__os__drive_history",
            "mcp__os__channel_read",
            "mcp__os__channel_search",
            "mcp__os__thread_open",
            "mcp__os__agent_list",
            "mcp__os__thread_send",
            "mcp__os__coordinator_send",
            "mcp__os__thread_done",
            "mcp__os__dm_thread",
            "mcp__os__memory_view",
            "mcp__os__memory_search",
            "mcp__os__memory_create",
            "mcp__os__memory_str_replace",
            "mcp__os__memory_insert",
            "mcp__os__memory_delete",
            "mcp__os__memory_rename",
            "mcp__os__plan_view",
            "mcp__os__plan_update",
            "mcp__os__wake_schedule",
            "mcp__os__wake_list",
            "mcp__os__wake_cancel",
            "mcp__os__skill_propose",
            "mcp__os__browser_open",
            "mcp__os__browser_snapshot",
            "mcp__os__browser_click",
            "mcp__os__browser_type",
            "mcp__os__browser_tabs",
        ]);
    });
});
