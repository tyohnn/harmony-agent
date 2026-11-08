import { describe, expect, it } from "vitest";

import { HOOK_EVENTS } from "@anthropic-ai/claude-agent-sdk";

import { TASK_TOOLS } from "./builtin-tools";
import { appendedPrompt, modelText, skillOptions, toolOptions } from "./real";
import { BROWSER_GUIDE } from "./runner/host";
import { OBSERVED, REPLACING, SETTING_SOURCES } from "./runner/execute";

describe("듣는 훅", () =>
{
    it("SDK 가 아는 훅 중에서 빠진 것은 기본 동작을 대신하는 둘뿐이다", () =>
    {
        const missing = HOOK_EVENTS.filter((name) => !OBSERVED.includes(name));

        expect(missing).toEqual([...REPLACING]);
        expect([...REPLACING].sort()).toEqual(["WorktreeCreate", "WorktreeRemove"]);
    });

    it("승인과 되묻기의 훅도 듣는다. 빈 답이면 결정을 내리지 않는다", () =>
    {
        expect(OBSERVED).toEqual(expect.arrayContaining(["PermissionRequest", "Elicitation", "ElicitationResult", "Setup"]));
    });
});

describe("읽는 설정", () =>
{
    // 2026-11-05 녹취: 「항상 허용」의 규칙은 작업 폴더의 `.claude/settings.local.json` 에 적힌다. 차례마다 `query()` 를 새로 열어서
    // 그 파일을 읽지 않으면 다음 차례가 같은 명령을 다시 묻는다
    it("항상 허용이 규칙을 적는 자리(작업 폴더의 로컬 설정)를 다음 차례가 읽는다", () =>
    {
        expect(SETTING_SOURCES).toContain("local");
    });

    it("사람의 컴퓨터 설정(~/.claude)은 읽지 않는다", () =>
    {
        expect(SETTING_SOURCES).not.toContain("user");
    });
});

describe("차례에 넘기는 MCP 서버", () =>
{
    const definition = { appendSystemPrompt: "", autoMemory: false as const, allowedTools: ["Read"], disallowedTools: [], alwaysAsk: [], hooks: {}, mcpServers: { os: { type: "http" as const, url: "http://예전-os" }, docs: { type: "http" as const, url: "http://docs" } } };

    it("배포가 연 세션의 차례는 정의 · 앱의 서버를 그대로 모으고 시스템 도구의 허용을 더한다. os 라는 이름의 서버를 빼는 일은 명세(turnSpec)가 한다", () =>
    {
        const options = toolOptions({
            definition,
            apps: { servers: { "sample-todo": { type: "http", url: "http://todo" } }, allowedTools: ["mcp__sample-todo__list_cards"], context: [] },
            system: { linked: ["os"], allowedTools: ["mcp__os__drive_list"] },
        });

        expect(Object.keys(options.mcpServers)).toEqual(["os", "docs", "sample-todo"]);
        expect(options.mcpServers.os?.url).toBe("http://예전-os");
        expect(options.allowedTools).toEqual(["Read", "mcp__sample-todo__list_cards", "mcp__os__drive_list", ...TASK_TOOLS]);
    });

    it("모든 차례에 작업 목록 도구를 켜고, 세션 밖에서 살 수 없는 내장 도구(예약 · 알림 · 말 보내기 · 작업 트리 · Workflow)를 뺀다", () =>
    {
        const options = toolOptions({});

        expect(options.allowedTools).toEqual(["TaskCreate", "TaskGet", "TaskList", "TaskUpdate"]);
        expect(options.disallowedTools).toEqual(expect.arrayContaining(["CronCreate", "ScheduleWakeup", "PushNotification", "SendMessage", "ListAgents", "EnterWorktree", "Workflow"]));
        expect(options.disallowedTools).not.toContain("Monitor");
        expect(options.disallowedTools).not.toContain("AskUserQuestion");
    });

    it("배포 없이 연 세션의 차례에는 os 서버도 시스템 도구의 허용도 없다", () =>
    {
        const options = toolOptions({ apps: { servers: { "sample-todo": { type: "http", url: "http://todo" } }, allowedTools: [], context: [] } });

        expect(Object.keys(options.mcpServers)).toEqual(["sample-todo"]);
        expect(options.allowedTools.some((name) => name.startsWith("mcp__os__"))).toBe(false);
    });
});

describe("차례에 넘기는 스킬 필터", () =>
{
    const definition = { appendSystemPrompt: "", autoMemory: false as const, allowedTools: [], disallowedTools: [], alwaysAsk: [], hooks: {}, mcpServers: {} };

    it("정의가 스킬을 적었으면 그 목록을 SDK 의 skills 로 넘긴다. 모두 버려져 빈 목록이어도 넘긴다", () =>
    {
        expect(skillOptions({ definition: { ...definition, skills: ["sample-todo:tidy", "pdf"] } })).toEqual({ skills: ["sample-todo:tidy", "pdf"] });
        expect(skillOptions({ definition: { ...definition, skills: [] } })).toEqual({ skills: [] });
    });

    it("정의가 스킬을 적지 않았거나 정의 없이 연 세션이면 skills 를 넘기지 않는다", () =>
    {
        expect(skillOptions({ definition })).toEqual({});
        expect(skillOptions({})).toEqual({});
    });
});

describe("모델 입력의 글", () =>
{
    it("채널의 브리핑 · 앱의 연결 목록 · 사람의 말 차례로 붙이고, 없는 것은 건너뛴다", () =>
    {
        expect(modelText("말", "브리핑", "<app-connections>…</app-connections>")).toBe("브리핑\n\n<app-connections>…</app-connections>\n\n말");
        expect(modelText("말", undefined, "목록")).toBe("목록\n\n말");
        expect(modelText("말", undefined, undefined)).toBe("말");
    });
});

describe("덧붙일 시스템 프롬프트", () =>
{
    it("브라우저의 안내는 브라우저가 있는 어댑터의 차례에만 붙고, 정의 · 드라이브의 안내 뒤에 선다", () =>
    {
        expect(appendedPrompt("정의의 말", "드라이브 안내", false)).toBe("정의의 말\n\n드라이브 안내");
        expect(appendedPrompt("정의의 말", undefined, true)).toBe(`정의의 말\n\n${BROWSER_GUIDE}`);
        expect(appendedPrompt(undefined, undefined, false)).toBe("");
    });
});
