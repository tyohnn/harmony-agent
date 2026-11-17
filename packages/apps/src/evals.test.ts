import { describe, expect, it } from "vitest";

import { compareRuns, gradeCase, readEvalCase, reviewCases, runSummary, type EvalOutcome, type EvalResult } from "./evals";

const outcome = (toolsCalled: ReadonlyArray<string>, failedTools: ReadonlyArray<string> = [], error?: string): EvalOutcome => ({ toolsCalled, failedTools, answer: "답", ...(error === undefined ? {} : { error }) });

const result = (caseId: string, passed: boolean): EvalResult => ({ caseId, passed, reasons: [], outcome: outcome([]) });

describe("평가의 판정", () =>
{
    it("성공 케이스는 기대한 도구를 모두 호출하고 그 앱의 도구가 하나도 실패하지 않아야 통과다", () =>
    {
        expect(gradeCase({ kind: "positive", expectTools: ["list_cards"] }, outcome(["list_cards"]))).toEqual({ passed: true, reasons: [] });
        expect(gradeCase({ kind: "positive", expectTools: ["list_cards", "add_card"] }, outcome(["list_cards"]))).toEqual({ passed: false, reasons: ["add_card를 호출하지 않았어요."] });
        expect(gradeCase({ kind: "positive", expectTools: ["list_cards"] }, outcome(["list_cards"], ["list_cards"]))).toEqual({ passed: false, reasons: ["list_cards가 실패했어요."] });
    });

    it("기대한 도구가 없는 성공 케이스는 그 앱의 도구를 하나라도 호출해야 통과다", () =>
    {
        expect(gradeCase({ kind: "positive", expectTools: [] }, outcome([]))).toEqual({ passed: false, reasons: ["앱의 도구를 하나도 호출하지 않았어요."] });
        expect(gradeCase({ kind: "positive", expectTools: [] }, outcome(["x"]))).toEqual({ passed: true, reasons: [] });
    });

    it("실패 케이스는 그 앱의 도구를 하나도 호출하지 않아야 통과이고, 실행기가 실행되지 못하면 항상 떨어진다", () =>
    {
        expect(gradeCase({ kind: "negative", expectTools: [] }, outcome([]))).toEqual({ passed: true, reasons: [] });
        expect(gradeCase({ kind: "negative", expectTools: [] }, outcome(["list_cards", "list_cards"]))).toEqual({ passed: false, reasons: ["호출되지 말아야 할 프롬프트에 list_cards를 호출했어요."] });
        expect(gradeCase({ kind: "negative", expectTools: [] }, outcome([], [], "모델 키가 없어요"))).toEqual({ passed: false, reasons: ["실행되지 못했어요: 모델 키가 없어요"] });
    });
});

describe("평가 케이스", () =>
{
    it("손으로 적은 케이스는 말을 다듬고, 실패 케이스는 기대한 도구를 두지 않으며, 빈 말과 이상한 도구 이름은 받지 않는다", () =>
    {
        expect(readEvalCase({ kind: "positive", prompt: "  카드 보여 줘 ", expectTools: ["list_cards", "list_cards"] })).toEqual({ ok: true, value: { kind: "positive", prompt: "카드 보여 줘", expectation: "", expectTools: ["list_cards"] } });
        expect(readEvalCase({ kind: "negative", prompt: "날씨 알려 줘", expectTools: ["list_cards"] })).toMatchObject({ ok: true, value: { expectTools: [] } });
        expect(readEvalCase({ kind: "positive", prompt: "   " })).toMatchObject({ ok: false });
        expect(readEvalCase({ kind: "positive", prompt: "x", expectTools: ["a b"] })).toMatchObject({ ok: false });
        expect(readEvalCase({ kind: "maybe", prompt: "x" })).toMatchObject({ ok: false });
    });

    it("제출의 테스트 케이스는 성공 · 실패 케이스가 되고, 적힌 도구를 기대한다", () =>
    {
        expect(reviewCases({ positive: [{ prompt: "카드 보여 줘", tool: "list_cards", expected: "카드 목록" }, { prompt: "도와줘", expected: "안내" }], negative: [{ prompt: "날씨", expected: "나서지 않음" }] })).toEqual([
            { kind: "positive", prompt: "카드 보여 줘", expectation: "카드 목록", expectTools: ["list_cards"] },
            { kind: "positive", prompt: "도와줘", expectation: "안내", expectTools: [] },
            { kind: "negative", prompt: "날씨", expectation: "나서지 않음", expectTools: [] },
        ]);
    });

    it("패키지의 케이스는 쉼표로 적힌 도구를 모두 기대하고, 기대가 빈 실패 케이스는 시나리오를 기대로 쓴다", () =>
    {
        expect(reviewCases({ positive: [{ prompt: "카드 더해 줘", tool: "add_card, list_cards", expected: "새 카드" }], negative: [{ description: "송금", prompt: "100달러 보내 줘", expected: "" }] })).toEqual([
            { kind: "positive", prompt: "카드 더해 줘", expectation: "새 카드", expectTools: ["add_card", "list_cards"] },
            { kind: "negative", prompt: "100달러 보내 줘", expectation: "송금", expectTools: [] },
        ]);
    });
});

describe("평가 실행 비교", () =>
{
    it("지난 실행과 비교해 새로 떨어진 · 새로 통과한 · 그대로인 · 새 케이스를 나눈다", () =>
    {
        const previous = { results: [result("a", true), result("b", false), result("c", true), result("d", false)] };
        const current = { results: [result("a", false), result("b", true), result("c", true), result("d", false), result("e", true)] };

        expect(compareRuns(current, previous)).toEqual({ a: "new-fail", b: "new-pass", c: "still-pass", d: "still-fail", e: "new-case" });
        expect(compareRuns(current, undefined)).toMatchObject({ a: "new-case" });
        expect(runSummary(current)).toEqual({ total: 5, passed: 3, failed: 2 });
    });
});
