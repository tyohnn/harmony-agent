import { Schema } from "effect";

/**
 * 콘솔의 평가 답(7d-4). 커널의 `EvalSet` 을 화면에 필요한 칸만 읽는다.
 */
export const EvalCaseView = Schema.Struct({
    id: Schema.String,
    kind: Schema.Literals(["positive", "negative"]),
    prompt: Schema.String,
    expectation: Schema.String,
    expectTools: Schema.Array(Schema.String),
    source: Schema.Literals(["review", "message", "manual"]),
    createdAt: Schema.String,
});

export type EvalCaseView = typeof EvalCaseView.Type;

const Outcome = Schema.Struct({
    toolsCalled: Schema.Array(Schema.String),
    failedTools: Schema.Array(Schema.String),
    answer: Schema.String,
    error: Schema.optionalKey(Schema.String),
});

const Change = Schema.Literals(["new-pass", "new-fail", "still-pass", "still-fail", "new-case"]);

export type CaseChange = typeof Change.Type;

export const EvalRunView = Schema.Struct({
    id: Schema.String,
    versionId: Schema.String,
    versionLabel: Schema.String,
    runner: Schema.Literals(["real", "scripted"]),
    status: Schema.Literals(["running", "done", "failed"]),
    startedAt: Schema.String,
    finishedAt: Schema.optionalKey(Schema.String),
    results: Schema.Array(Schema.Struct({ caseId: Schema.String, passed: Schema.Boolean, reasons: Schema.Array(Schema.String), outcome: Outcome })),
    summary: Schema.Struct({ total: Schema.Number, passed: Schema.Number, failed: Schema.Number }),
    changes: Schema.Record(Schema.String, Change),
});

export type EvalRunView = typeof EvalRunView.Type;

export const EvalSetView = Schema.Struct({
    appId: Schema.String,
    cases: Schema.Array(EvalCaseView),
    runs: Schema.Array(EvalRunView),
    versions: Schema.Array(Schema.Struct({ id: Schema.String, version: Schema.String })),
    runner: Schema.NullOr(Schema.Literals(["real", "scripted"])),
});

export type EvalSetView = typeof EvalSetView.Type;

export const KIND_LABEL: Readonly<Record<EvalCaseView["kind"], string>> = { positive: "도구를 불러야 할 말", negative: "도구를 부르지 말아야 할 말" };

export const SOURCE_LABEL: Readonly<Record<EvalCaseView["source"], string>> = { review: "제출", message: "대화", manual: "직접" };

export const RUNNER_LABEL: Readonly<Record<EvalRunView["runner"], string>> = { real: "모델", scripted: "시험 실행기" };

/** 지난 실행과 견준 바뀜. 그대로면 적지 않는다 */
export const changeLabel = (change: CaseChange | undefined): string | undefined =>
    change === "new-fail" ? "새로 실패" : change === "new-pass" ? "새로 통과" : change === "new-case" ? "새 케이스" : undefined;

/** 쉼표나 띄어쓰기로 적은 도구 이름들 */
export const toolList = (text: string): ReadonlyArray<string> => text.split(/[\s,]+/).map((tool) => tool.trim()).filter((tool) => tool !== "");
