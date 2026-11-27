import { describe, expect, it } from "vitest";

import { SYSTEM_TOOLS } from "./index";
import { catalogIssues, sdkToolName } from "./registry";

describe("시스템 도구 모두", () =>
{
    it("DB 의 도구는 이름의 규칙을 지키고 MCP 이름이 겹치지 않는다", () =>
    {
        expect(catalogIssues(SYSTEM_TOOLS)).toEqual([]);
    });

    it("모델에게는 os 서버의 드라이브 도구 넷 · 채널 도구 셋 · 에이전트 나열 하나 · 말 전하기 둘 · 스레드 끝내기 하나 · 메모리 여덟(보기 · 목록 · 찾기 · 쓰기 다섯) · 작업 열(보드 읽기 · 만들기 · 담당하기 · 해제 · 막기 · 풀기 · 완료 · 실패 · 취소 · 다시 열기) · 재실행 셋 · 스킬 제안 하나 · 사람의 브라우저 다섯 · 워크플로 검사 하나로 보인다", () =>
    {
        expect(SYSTEM_TOOLS.map((tool) => sdkToolName(tool.name))).toEqual([
            "mcp__os__drive_list",
            "mcp__os__drive_read",
            "mcp__os__drive_write",
            "mcp__os__drive_history",
            "mcp__os__project_read",
            "mcp__os__project_search",
            "mcp__os__thread_open",
            "mcp__os__agent_list",
            "mcp__os__thread_send",
            "mcp__os__coordinator_send",
            "mcp__os__thread_done",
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
            "mcp__os__browser_open",
            "mcp__os__browser_snapshot",
            "mcp__os__browser_click",
            "mcp__os__browser_type",
            "mcp__os__browser_tabs",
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
    });
});
