import { describe, expect, it } from "vitest";

import { HOOK_EVENTS } from "@anthropic-ai/claude-agent-sdk";

import { OBSERVED, REPLACING, SETTING_SOURCES } from "./real";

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
