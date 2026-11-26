import { afterEach, describe, expect, it } from "vitest";

import { actWorkflowNode, installWorkflowHost, tickWorkflowRun, type WorkflowRun } from "./durable";
import { fakeHost, workflow } from "./testing";

const run: WorkflowRun = { tenantId: "t1", runId: "run-1", runnerId: "user-1", source: workflow("await ctx.tools.erp.close({});"), input: {}, apps: ["erp"] };

afterEach(() => installWorkflowHost(undefined));

describe("durable 실행의 단계 몸통", () =>
{
    it("다시 돌리기 한 번은 새 노드와 함께 쓴 해석기 시간을 돌려준다", async () =>
    {
        const result = await tickWorkflowRun(run, []);

        expect(result).toMatchObject({ kind: "nodes", nodes: [{ kind: "tool", app: "erp", tool: "close", input: {} }] });
        expect(result.cpuMs).toBeGreaterThan(0);
    });

    it("실행할 쪽을 넣지 않은 서버는 노드를 실행하지 않고 unavailable 로 기록한다", async () =>
    {
        expect(await actWorkflowNode(run, { kind: "tool", app: "erp", tool: "close", input: {} })).toMatchObject({ ok: false, error: { code: "unavailable" } });
    });

    it("넣은 실행할 쪽으로 노드를 실행하고, 올릴 때 읽은 앱 밖의 도구는 막는다", async () =>
    {
        const host = fakeHost();
        installWorkflowHost(async () => host);

        expect(await actWorkflowNode(run, { kind: "tool", app: "erp", tool: "close", input: {} })).toEqual({ ok: true, value: null });
        expect(await actWorkflowNode(run, { kind: "tool", app: "gmail", tool: "send", input: {} })).toMatchObject({ ok: false, error: { code: "app_not_declared" } });
        expect(host.calls).toEqual(["tool:erp.close"]);
    });
});
