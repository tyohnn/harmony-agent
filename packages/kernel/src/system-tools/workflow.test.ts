import { describe, expect, it } from "vitest";

import { localConfig } from "../config";
import { workflow } from "../workflow/testing";
import { SYSTEM_TOOLS } from "./index";
import type { ToolOutcome } from "./registry";

const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const check = async (source: string): Promise<ToolOutcome> =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === "workflow.check");
    if (tool === undefined)
    {
        throw new Error("workflow.check 가 없다");
    }

    return tool.call({ source }, { sessionId: "s", instanceId: "i" }, config);
};

describe("workflow.check", () =>
{
    it("고용한 에이전트가 연 세션 모두에 읽기만 하는 도구로 붙는다", () =>
    {
        expect(SYSTEM_TOOLS.find((tool) => tool.name === "workflow.check")).toMatchObject({ access: "deployment", readOnly: true });
    });

    it("검사를 지난 코드는 이름 · 트리거 · 부르는 앱을 돌려준다", async () =>
    {
        expect(await check(workflow("await ctx.tools.erp.close({});\nawait ctx.tools.slack.post({});"))).toEqual({
            ok: true,
            data: { name: "본보기", triggers: [{ kind: "schedule", cron: "0 9 1 * *", timeZone: "Asia/Seoul" }], apps: ["erp", "slack"] },
        });
    });

    it("금지된 이름은 줄 번호 · 고칠 길 · 오류 코드를 담아 실패한다", async () =>
    {
        const outcome = await check(workflow("const now = Date.now();"));

        expect(outcome.ok).toBe(false);
        expect(outcome.ok ? "" : outcome.message).toMatch(/8번째 줄: Date 는 쓸 수 없어요.*\(forbidden\)/);
    });

    it("맨 위 코드가 끝나지 않으면 실행의 한도(2초)보다 짧은 검사의 한도에서 끊고 실패한다", async () =>
    {
        const started = performance.now();
        const outcome = await check(`for (;;) { }\n${workflow("")}`);

        expect(outcome.ok ? "" : outcome.message).toContain("(timeout)");
        expect(performance.now() - started).toBeLessThan(1500);
    });

    it("defineWorkflow 의 모양이 아니면 코드를 실행하지 않고 고칠 길을 담아 실패한다", async () =>
    {
        const outcome = await check("import { defineWorkflow } from \"@harmony/workflow\";\nexport default defineWorkflow({ name: \"a\" });");

        expect(outcome.ok ? "" : outcome.message).toContain("(definition)");
    });
});
