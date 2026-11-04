import { describe, expect, it } from "vitest";

import { activityLabel } from "./activity";
import type { SessionEvent } from "./events";
import { fold } from "./view";

const started: SessionEvent = { kind: "session.started", sessionId: "s1", model: "m", cwd: "/w", tools: ["Bash"], permissionMode: "default" };
const said: SessionEvent = { kind: "user.said", text: "검사 돌려 줘" };

describe("도는 중 표시", () =>
{
    it("도는 도구 호출에 설명이 있으면 그 설명을 보인다", () =>
    {
        const view = fold([started, said, { kind: "tool.called", toolUseId: "t1", name: "Bash", input: { command: "npm test", description: "Run all checks" } }]);

        expect(activityLabel(view)).toBe("Run all checks");
    });

    it("도는 호출이 없으면 진행 중인 작업의 진행형을, 그것도 없으면 「생각 중」을 보인다", () =>
    {
        const working = fold([started, said, { kind: "tool.called", toolUseId: "t1", name: "TaskCreate", input: { subject: "검사", description: "", activeForm: "검사하는 중" } }, { kind: "tool.returned", toolUseId: "t1", output: "ok", isError: false }, { kind: "tool.called", toolUseId: "t2", name: "TaskUpdate", input: { taskId: "1", status: "in_progress" } }, { kind: "tool.returned", toolUseId: "t2", output: "ok", isError: false }]);

        expect(activityLabel(working)).toBe("검사하는 중");
        expect(activityLabel(fold([started, said]))).toBe("생각 중");
    });

    it("승인을 기다리면 「승인을 기다리는 중」을 보인다", () =>
    {
        const view = fold([
            started,
            said,
            { kind: "tool.called", toolUseId: "t1", name: "Bash", input: { command: "rm a", description: "Remove a" } },
            { kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Bash", input: { command: "rm a" } },
        ]);

        expect(activityLabel(view)).toBe("승인을 기다리는 중");
    });
});
