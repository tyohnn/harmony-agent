import { describe, expect, it } from "vitest";

import { agentAnswer, agentOutcome, clipAnswer } from "./agent";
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

describe("에이전트에게 맡긴 일의 결과", () =>
{
    it("답이 없으면 1시간이 지난 것이라 timeout 이다", () =>
    {
        expect(LIMITS.agentMs).toBe(60 * 60 * 1000);
        expect(agentOutcome(undefined)).toMatchObject({ ok: false, error: { code: "timeout", message: expect.stringContaining("1시간") } });
    });

    it("적은 답은 코드가 받은 결과 그대로 읽힌다", () =>
    {
        const done = { ok: true, value: { text: "세 곳", thread: "t" } } as const;
        const failed = { ok: false, error: { code: "agent_failed", message: "끝내지 못했어요." } } as const;

        expect(agentOutcome(agentAnswer(done))).toEqual(done);
        expect(agentOutcome(agentAnswer(failed))).toEqual(failed);
    });

    it("모양이 틀린 답은 agent_failed 로 읽는다", () =>
    {
        expect(agentOutcome("엉뚱한 값")).toMatchObject({ ok: false, error: { code: "agent_failed" } });
        expect(agentOutcome({ ok: false, error: { code: 1 } })).toMatchObject({ ok: false, error: { code: "agent_failed" } });
    });

    it("마지막 답은 바이트로 재어 자르고 자른 표시를 붙인다. 한글을 가운데에서 끊지 않는다", () =>
    {
        const text = "가".repeat(100);
        const clipped = clipAnswer(text, 60);

        expect(clipAnswer("짧은 답", 60)).toBe("짧은 답");
        expect(new TextEncoder().encode(clipped).length).toBeLessThanOrEqual(60);
        expect(clipped.endsWith("…(잘림)")).toBe(true);
        expect(clipped.replace("…(잘림)", "")).toMatch(/^가+$/);
    });
});
