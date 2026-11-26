import { describe, expect, it } from "vitest";

import type { WorkflowNode } from "./node";
import { decideReplay, type Step } from "./journal";
import { LIMITS } from "./limits";

const listInvoices: WorkflowNode = { kind: "tool", app: "erp", tool: "listInvoices", input: { month: "last", limit: 10 } };
const step: Step = { node: listInvoices, outcome: { ok: true, value: [{ id: "inv-1" }] } };

describe("다시 돌리기의 판정", () =>
{
    it("끝난 노드은 다시 돌릴 때 실행하지 않고 기록된 결과를 돌려준다", () =>
    {
        expect(decideReplay([step], 0, listInvoices)).toEqual({ kind: "replay", outcome: step.outcome });
    });

    it("입력의 키 차례가 달라도 같은 노드로 본다", () =>
    {
        const reordered: WorkflowNode = { kind: "tool", app: "erp", tool: "listInvoices", input: { limit: 10, month: "last" } };

        expect(decideReplay([step], 0, reordered).kind).toBe("replay");
    });

    it("다시 돌린 코드가 기록과 다른 노드을 내면 실행을 실패로 닫는다. 코드가 결정적이지 않다는 뜻이다", () =>
    {
        const other: WorkflowNode = { kind: "tool", app: "erp", tool: "listInvoices", input: { month: "this", limit: 10 } };

        expect(decideReplay([step], 0, other)).toEqual({ kind: "diverged", expected: "ctx.tools.erp.listInvoices", got: "ctx.tools.erp.listInvoices" });
        expect(decideReplay([step], 0, { kind: "sleep", ms: 1000 })).toEqual({ kind: "diverged", expected: "ctx.tools.erp.listInvoices", got: "ctx.sleep(1000ms)" });
    });

    it("기록 끝 다음의 노드는 새 단계다", () =>
    {
        expect(decideReplay([step], 1, { kind: "sleep", ms: 1000 })).toEqual({ kind: "new" });
    });

    it("1,000번째 단계까지 실행하고 1,001번째 단계에서 실패로 닫는다", () =>
    {
        const journal: ReadonlyArray<Step> = Array.from({ length: LIMITS.steps - 1 }, () => step);

        expect(decideReplay(journal, LIMITS.steps - 1, listInvoices)).toEqual({ kind: "new" });
        expect(decideReplay([...journal, step], LIMITS.steps, listInvoices)).toEqual({ kind: "over_limit" });
    });
});
