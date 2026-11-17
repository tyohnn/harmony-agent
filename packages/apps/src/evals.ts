import { Option, Schema } from "effect";

import type { TestCase } from "./submission";

/**
 * 콘솔의 평가(7d-4). 개발자가 앱마다 평가 세트를 두고, 버전 하나에 돌려 이전 실행과 비교한다.
 *
 * ⚠ **자동 판정은 도구로만 한다.** 성공 케이스는 기대한 도구를 모두 호출했고 그 앱의 도구가 하나도 실패하지 않았으면 통과, 실패 케이스(앱이
 *    호출되지 말아야 할 프롬프트)는 그 앱의 도구를 하나도 호출하지 않았으면 통과다. 「보여야 할 것」은 사람이 답과 나란히 읽고 판단한다.
 * ⚠ 케이스의 출처는 셋이다. 제출의 테스트 케이스(성공 5 · 실패 3) · 공유된 세션에서 선택한 말 · 손으로 적은 것.
 * ⚠ 평가 세트와 실행은 패키지의 것이고 조직의 경계를 건너는 전역 표다. 공유된 세션에서 선택한 말은 가명이 된 텍스트 그대로 담긴다.
 */
export type EvalKind = "positive" | "negative";

export type EvalSource = "review" | "message" | "manual";

export interface EvalCase
{
    readonly id: string;
    readonly bundleId: string;
    readonly kind: EvalKind;
    readonly prompt: string;
    /** 사람이 읽고 판단할 「보여야 할 것」 */
    readonly expectation: string;
    /** 호출해야 할 그 앱의 도구 이름(접두어 없이). 성공 케이스만 쓴다 */
    readonly expectTools: ReadonlyArray<string>;
    readonly source: EvalSource;
    readonly createdAt: string;
}

export type NewEvalCase = Omit<EvalCase, "createdAt"> & { readonly now: string };

/** 실행기가 케이스 하나를 실행한 결과 */
export interface EvalOutcome
{
    /** 그 앱의 도구 가운데 호출한 것(접두어 없이, 호출한 턴) */
    readonly toolsCalled: ReadonlyArray<string>;
    /** 그 앱의 도구 가운데 실패한 것 */
    readonly failedTools: ReadonlyArray<string>;
    readonly answer: string;
    /** 실행기가 실행되지 못했으면 이유 */
    readonly error?: string;
}

export interface EvalResult
{
    readonly caseId: string;
    readonly passed: boolean;
    /** 떨어진 이유(사용자 메시지). 통과면 비어 있다 */
    readonly reasons: ReadonlyArray<string>;
    readonly outcome: EvalOutcome;
}

/** 실행기. 실물은 Agent SDK 로 모델을 호출하고, 시험 실행기는 모델 없이 기대한 도구를 직접 호출한다 */
export type EvalRunner = "real" | "scripted";

export interface EvalRun
{
    readonly id: string;
    readonly bundleId: string;
    readonly versionId: string;
    readonly runner: EvalRunner;
    readonly status: "running" | "done" | "failed";
    readonly startedAt: string;
    readonly finishedAt?: string;
    readonly results: ReadonlyArray<EvalResult>;
}

export const PROMPT_LIMIT = 2000;

export const EXPECTATION_LIMIT = 1000;

const ToolName = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_.-]{1,64}$/));

const CaseInput = Schema.Struct({
    kind: Schema.Literals(["positive", "negative"]),
    prompt: Schema.String,
    expectation: Schema.optionalKey(Schema.String),
    expectTools: Schema.optionalKey(Schema.Array(ToolName)),
});

export type CaseRead = { readonly ok: true; readonly value: Pick<EvalCase, "kind" | "prompt" | "expectation" | "expectTools"> } | { readonly ok: false; readonly reason: string };

/** 손으로 적거나 대화에서 선택한 케이스를 읽는다. 실패 케이스는 기대한 도구를 두지 않는다 */
export const readEvalCase = (input: unknown): CaseRead =>
{
    const decoded = Schema.decodeUnknownOption(CaseInput)(input);

    if (Option.isNone(decoded))
    {
        return { ok: false, reason: "케이스의 칸을 읽지 못했어요. 종류 · 프롬프트 · 도구 이름을 확인해 주세요." };
    }

    const prompt = decoded.value.prompt.trim();
    const expectation = (decoded.value.expectation ?? "").trim();

    if (prompt === "" || prompt.length > PROMPT_LIMIT)
    {
        return { ok: false, reason: `사람이 말한 것을 ${PROMPT_LIMIT}자 안으로 적어 주세요.` };
    }

    if (expectation.length > EXPECTATION_LIMIT)
    {
        return { ok: false, reason: `보여야 할 것은 ${EXPECTATION_LIMIT}자까지예요.` };
    }

    const tools = decoded.value.kind === "negative" ? [] : [...new Set(decoded.value.expectTools ?? [])];

    return { ok: true, value: { kind: decoded.value.kind, prompt, expectation, expectTools: tools } };
};

/** 제출의 테스트 케이스를 평가 케이스의 칸으로. 성공 케이스에 도구가 적혀 있으면(쉼표로 여럿) 그 도구들을 기대한다. 실패 케이스의 기대는 비면 시나리오다 */
export const reviewCases = (review: { readonly positive: ReadonlyArray<TestCase>; readonly negative: ReadonlyArray<TestCase> }): ReadonlyArray<Pick<EvalCase, "kind" | "prompt" | "expectation" | "expectTools">> => [
    ...review.positive.map((entry) => ({ kind: "positive" as const, prompt: entry.prompt.trim(), expectation: entry.expected.trim(), expectTools: (entry.tool ?? "").split(/[\s,]+/).filter((name) => name !== "") })),
    ...review.negative.map((entry) => ({ kind: "negative" as const, prompt: entry.prompt.trim(), expectation: entry.expected.trim() === "" ? (entry.description ?? "").trim() : entry.expected.trim(), expectTools: [] })),
];

export const gradeCase = (evalCase: Pick<EvalCase, "kind" | "expectTools">, outcome: EvalOutcome): Pick<EvalResult, "passed" | "reasons"> =>
{
    if (outcome.error !== undefined)
    {
        return { passed: false, reasons: [`실행되지 못했어요: ${outcome.error}`] };
    }

    if (evalCase.kind === "negative")
    {
        return outcome.toolsCalled.length === 0 ? { passed: true, reasons: [] } : { passed: false, reasons: [`호출되지 말아야 할 프롬프트에 ${[...new Set(outcome.toolsCalled)].join(", ")}를 호출했어요.`] };
    }

    const missing = evalCase.expectTools.filter((tool) => !outcome.toolsCalled.includes(tool));
    const reasons = [
        ...missing.map((tool) => `${tool}를 호출하지 않았어요.`),
        ...[...new Set(outcome.failedTools)].map((tool) => `${tool}가 실패했어요.`),
        ...(evalCase.expectTools.length === 0 && outcome.toolsCalled.length === 0 ? ["앱의 도구를 하나도 호출하지 않았어요."] : []),
    ];

    return { passed: reasons.length === 0, reasons };
};

export const runSummary = (run: Pick<EvalRun, "results">): { readonly total: number; readonly passed: number; readonly failed: number } => ({
    total: run.results.length,
    passed: run.results.filter((result) => result.passed).length,
    failed: run.results.filter((result) => !result.passed).length,
});

export type CaseChange = "new-pass" | "new-fail" | "still-pass" | "still-fail" | "new-case";

/** 지난 실행과 비교한 케이스마다의 바뀜. 지난 실행에 없던 케이스는 `new-case` 다 */
export const compareRuns = (current: Pick<EvalRun, "results">, previous: Pick<EvalRun, "results"> | undefined): Readonly<Record<string, CaseChange>> =>
    Object.fromEntries(current.results.map((result) =>
    {
        const before = previous?.results.find((row) => row.caseId === result.caseId);

        if (before === undefined)
        {
            return [result.caseId, "new-case"];
        }

        return [result.caseId, result.passed ? (before.passed ? "still-pass" : "new-pass") : (before.passed ? "new-fail" : "still-fail")];
    }));
