import { describe, expect, it } from "vitest";

import { approvalOutcome } from "./approval";
import { workflowToolGate } from "./gate";
import { LIMITS } from "./limits";

const DAY = 24 * 60 * 60 * 1000;

describe("워크플로의 도구 권한", () =>
{
    it("워크플로는 승인 없이 돈다. 늘 묻기 도구도 묻지 않고 실행한다", () =>
    {
        expect(workflowToolGate(["ask", undefined])).toBe("run");
        expect(workflowToolGate(["allow", "ask"])).toBe("run");
    });

    it("끄기 도구는 워크플로에서도 실행하지 않는다", () =>
    {
        expect(workflowToolGate(["block", undefined])).toBe("refuse");
        expect(workflowToolGate(["ask", "block"])).toBe("refuse");
        expect(workflowToolGate(["allow", "block"])).toBe("refuse");
    });

    it("어느 겹도 막지 않으면 바로 실행한다", () =>
    {
        expect(workflowToolGate([])).toBe("run");
        expect(workflowToolGate([undefined, "allow"])).toBe("run");
    });
});

describe("승인 노드의 기다림", () =>
{
    it("승인을 7일 기다리면 거절로 보고 다음으로 간다", () =>
    {
        expect(approvalOutcome(undefined, LIMITS.waitMs)).toEqual({ approved: false, reason: "timeout" });
        expect(approvalOutcome(undefined, 7 * DAY - 1)).toBeUndefined();
    });

    it("사람이 답하면 기다린 시간과 상관없이 그 답을 따른다", () =>
    {
        expect(approvalOutcome(true, 8 * DAY)).toEqual({ approved: true });
        expect(approvalOutcome(false, 0)).toEqual({ approved: false, reason: "rejected" });
    });
});
