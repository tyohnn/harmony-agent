import { describe, expect, it } from "vitest";

import { activityLabel, currentActivity, turnTokens } from "./activity";
import type { SessionEvent } from "./events";
import { fold } from "./view";

const started: SessionEvent = { kind: "session.started", sessionId: "s1", model: "m", cwd: "/w", tools: ["Bash"], permissionMode: "default" };
const said: SessionEvent = { kind: "user.said", text: "검사 돌려 줘" };
const finished: SessionEvent = {
    kind: "session.finished",
    subtype: "success",
    isError: false,
    costUsd: 0.01,
    durationMs: 1000,
    turns: 1,
    usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0 },
};

describe("실행 중 표시", () =>
{
    it("실행되는 도구 호출에 설명이 있으면 그 설명을 보이고 펼칠 표(▸)를 단다", () =>
    {
        const view = fold([started, said, { kind: "tool.called", toolUseId: "t1", name: "Bash", input: { command: "npm test", description: "Run all checks" } }]);

        expect(currentActivity(view)).toEqual({ kind: "tool", label: "Run all checks", more: true });
        expect(activityLabel(view)).toBe("Run all checks");
    });

    it("설명 없이 실행되는 명령은 「실행 중 명령어」로, 다른 도구는 도구 이름과 대상으로 보이고 펼칠 표를 달지 않는다", () =>
    {
        const command = fold([started, said, { kind: "tool.called", toolUseId: "t1", name: "Bash", input: { command: "npm test" } }]);
        const read = fold([started, said, { kind: "tool.called", toolUseId: "t1", name: "Read", input: { file_path: "/w/README.md" } }]);

        expect(currentActivity(command)).toEqual({ kind: "tool", label: "실행 중 명령어", more: false });
        expect(currentActivity(read)).toEqual({ kind: "tool", label: "Read(README.md)", more: false });
    });

    it("실행되는 호출이 없으면 진행 중인 작업의 진행형을, 그것도 없으면 「생각 중」을 보인다", () =>
    {
        const working = fold([started, said, { kind: "tool.called", toolUseId: "t1", name: "TaskCreate", input: { subject: "검사", description: "", activeForm: "검사하는 중" } }, { kind: "tool.returned", toolUseId: "t1", output: "ok", isError: false }, { kind: "tool.called", toolUseId: "t2", name: "TaskUpdate", input: { taskId: "1", status: "in_progress" } }, { kind: "tool.returned", toolUseId: "t2", output: "ok", isError: false }]);

        expect(currentActivity(working)).toEqual({ kind: "status", label: "검사하는 중" });
        expect(currentActivity(fold([started, said]))).toEqual({ kind: "status", label: "생각 중" });
    });

    it("지난 턴에 답을 받지 못한 호출은 이번 턴의 실행 중 표시에 보이지 않는다", () =>
    {
        const view = fold([
            started,
            said,
            { kind: "tool.called", toolUseId: "t1", name: "Bash", input: { command: "sleep 1", description: "Wait" } },
            finished,
            { kind: "user.said", text: "다음" },
        ]);

        expect(currentActivity(view)).toEqual({ kind: "status", label: "생각 중" });
    });

    it("승인을 기다리면 「승인을 기다리는 중」을 보인다", () =>
    {
        const view = fold([
            started,
            said,
            { kind: "tool.called", toolUseId: "t1", name: "Bash", input: { command: "rm a", description: "Remove a" } },
            { kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Bash", input: { command: "rm a" } },
        ]);

        expect(currentActivity(view)).toEqual({ kind: "status", label: "승인을 기다리는 중" });
    });

    it("이번 턴의 토큰은 모델이 쓴 답의 텍스트와 도구 호출의 입력을 네 글자에 한 토큰으로 추정하고, 지난 턴은 세지 않는다", () =>
    {
        const view = fold([
            started,
            said,
            { kind: "assistant.text", messageId: "m1", index: 0, text: "지난 턴의 답".repeat(50) },
            finished,
            { kind: "user.said", text: "다음" },
            { kind: "assistant.text", messageId: "m2", index: 0, text: "a".repeat(80) },
            { kind: "tool.called", toolUseId: "t1", name: "Bash", input: { command: "ab" } },
        ]);

        // 답 80자 + 입력 `{"command":"ab"}` 16자 = 96자
        expect(turnTokens(view)).toBe(24);
        expect(turnTokens(fold([started, said]))).toBe(0);
    });
});
