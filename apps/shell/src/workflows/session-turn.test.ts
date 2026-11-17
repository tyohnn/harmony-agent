import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DurableTurn, SliceOutcome } from "@os-playground/kernel";

import { MAX_SLICES, sessionTurn } from "./session-turn";
import { failStep, pendingStep, settleStep, sliceStep } from "./steps";

/**
 * 턴 워크플로의 순서(`session-turn.ts`). Workflow 의 빌드 플러그인 없이 실행하면 지시문은 아무 일도 하지 않으므로, `workflow` 와 단계를 대체해 순서만 확인한다.
 * 단계의 몸통은 커널의 `durable.test.ts` 가 확인한다.
 */
vi.mock("workflow", () => ({
    createHook: vi.fn(({ token }: { token: string }) => Object.assign(Promise.resolve(token.endsWith("r2") ? "allow" : "deny"), { dispose: vi.fn() })),
    sleep: vi.fn(() => new Promise(() => undefined)),
}));

vi.mock("./steps", () => ({ sliceStep: vi.fn(), pendingStep: vi.fn(), settleStep: vi.fn(), failStep: vi.fn() }));

const turn = (sessionId: string): DurableTurn => ({
    tenantId: "t1",
    principal: { kind: "system", via: "hook" },
    sessionId,
    message: { text: "README 고쳐 줘", attachments: [], excerpts: [] },
    start: 0,
    index: 0,
    appContext: [],
});

const sliced = (parked: ReadonlyArray<string> = []): SliceOutcome => ({
    kind: "sliced",
    reason: parked.length === 0 ? "deadline" : "approval",
    retry: [],
    cut: [],
    parked: parked.map((requestId) => ({ requestId, toolUseId: requestId, toolName: "Bash", input: {} })),
});

beforeEach(() =>
{
    vi.mocked(sliceStep).mockReset();
    vi.mocked(pendingStep).mockReset();
    vi.mocked(settleStep).mockReset().mockResolvedValue(undefined);
    vi.mocked(failStep).mockReset();
});

describe("턴 워크플로", () =>
{
    it("끝난 턴을 정리하고, 대기열의 다음 메시지로 연 턴을 이어 실행한다", async () =>
    {
        vi.mocked(sliceStep).mockResolvedValue({ kind: "finished" });
        vi.mocked(settleStep).mockResolvedValueOnce(turn("둘")).mockResolvedValueOnce(undefined);

        await sessionTurn(turn("하나"));

        expect(vi.mocked(sliceStep).mock.calls.map(([input]) => [input.sessionId, input.slice])).toEqual([["하나", 0], ["둘", 0]]);
        expect(settleStep).toHaveBeenCalledTimes(2);
    });

    it("마감에 닿은 조각은 그 결과를 들고 다음 조각으로 잇는다", async () =>
    {
        vi.mocked(sliceStep).mockResolvedValueOnce(sliced()).mockResolvedValueOnce({ kind: "finished" });

        await sessionTurn(turn("하나"));

        expect(vi.mocked(sliceStep).mock.calls[1]?.[0]).toMatchObject({ slice: 1, previous: sliced() });
        expect(vi.mocked(sliceStep).mock.calls[1]?.[0].answers).toBeUndefined();
        expect(pendingStep).not.toHaveBeenCalled();
    });

    it("맡겨 둔 질문은 DB 에 있는 답을 쓰고, 없는 질문은 훅을 모두 세운 뒤 그 답을 기다려 다음 조각에 넘긴다", async () =>
    {
        vi.mocked(sliceStep).mockResolvedValueOnce(sliced(["r1", "r2"])).mockResolvedValueOnce({ kind: "finished" });
        vi.mocked(pendingStep).mockResolvedValue({ answered: { r1: "deny" }, waiting: [{ requestId: "r2", token: "approval:하나:r2" }] });

        await sessionTurn(turn("하나"));

        expect(vi.mocked(sliceStep).mock.calls[1]?.[0]).toMatchObject({ slice: 1, answers: { r1: "deny", r2: "allow" } });
    });

    it("훅을 세운 뒤 DB 를 다시 읽어, 훅이 서기 전에 적힌 답을 훅 대신 쓴다", async () =>
    {
        vi.mocked(sliceStep).mockResolvedValueOnce(sliced(["r2"])).mockResolvedValueOnce({ kind: "finished" });
        vi.mocked(pendingStep)
            .mockResolvedValueOnce({ answered: {}, waiting: [{ requestId: "r2", token: "approval:하나:r2" }] })
            .mockResolvedValueOnce({ answered: { r2: "deny" }, waiting: [] });

        await sessionTurn(turn("하나"));

        expect(pendingStep).toHaveBeenCalledTimes(2);
        expect(vi.mocked(sliceStep).mock.calls[1]?.[0]).toMatchObject({ answers: { r2: "deny" } });
    });

    it("조각이 실패하면 턴을 실패로 닫고 대기열로 넘어간다", async () =>
    {
        vi.mocked(sliceStep).mockRejectedValue(new Error("단계가 함수 한도에서 끊겼어요"));

        await sessionTurn(turn("하나"));

        expect(failStep).toHaveBeenCalledWith(turn("하나"), "턴을 이어 가지 못했어요: 단계가 함수 한도에서 끊겼어요");
        expect(settleStep).toHaveBeenCalledTimes(1);
    });

    it("조각을 한도만큼 이어도 끝나지 않으면 턴을 실패로 닫는다", async () =>
    {
        vi.mocked(sliceStep).mockResolvedValue(sliced());

        await sessionTurn(turn("하나"));

        expect(sliceStep).toHaveBeenCalledTimes(MAX_SLICES);
        expect(failStep).toHaveBeenCalledWith(turn("하나"), expect.stringContaining(`${MAX_SLICES}번째 조각`));
    });
});
