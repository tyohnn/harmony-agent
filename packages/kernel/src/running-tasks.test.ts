import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";

import { runningTasks } from "./running-tasks";

/** SDK 의 메시지 타입은 칸이 많아 손으로 다 채우지 않는다. 녹화를 읽을 때처럼 여기서 그 타입으로 읽는다 */
const sdk = (value: object): SDKMessage => value as SDKMessage;

const system = (subtype: string, fields: object): SDKMessage => sdk({ type: "system", subtype, ...fields, uuid: "00000000-0000-0000-0000-000000000000", session_id: "s1" });

describe("실행되는 턴의 작업", () =>
{
    it("task_started 로 시작한 작업은 작업 번호로도, 그 작업을 실행한 도구 호출의 번호로도 찾는다", () =>
    {
        const tasks = runningTasks();

        tasks.observe(system("task_started", { task_id: "a1", tool_use_id: "toolu_task", description: "Review", task_type: "local_agent" }));

        expect(tasks.resolve("a1")).toBe("a1");
        expect(tasks.resolve("toolu_task")).toBe("a1");
    });

    it("task_started 보다 작업 목록에 먼저 선 작업도 찾는다", () =>
    {
        const tasks = runningTasks();

        tasks.observe(system("background_tasks_changed", { tasks: [{ task_id: "b1", task_type: "local_bash", description: "Sleep" }] }));

        expect(tasks.resolve("b1")).toBe("b1");
    });

    it("task_notification 이나 끝난 상태의 task_updated 가 오면 그 작업은 더 찾지 못한다", () =>
    {
        const tasks = runningTasks();

        tasks.observe(system("task_started", { task_id: "b1", tool_use_id: "toolu_1", description: "Sleep" }));
        tasks.observe(system("task_started", { task_id: "b2", tool_use_id: "toolu_2", description: "Watch" }));
        tasks.observe(system("task_notification", { task_id: "b1", tool_use_id: "toolu_1", status: "completed", output_file: "", summary: "" }));
        tasks.observe(system("task_updated", { task_id: "b2", patch: { status: "killed" } }));

        expect([tasks.resolve("b1"), tasks.resolve("toolu_1"), tasks.resolve("b2"), tasks.resolve("toolu_2")]).toEqual([undefined, undefined, undefined, undefined]);
    });

    it("모르는 번호는 찾지 못한다", () =>
    {
        expect(runningTasks().resolve("nope")).toBeUndefined();
    });
});
