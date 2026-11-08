import { Option, Schema } from "effect";

import { CHECK_NAMES, type CheckView } from "./store";

/**
 * 제출 화면(7c-3)의 순수 규칙. 리뷰 정보 시트의 네 단계가 채워졌는지, 검사와 리뷰 정보에서 「발견한 것」을 짓는 법, 이 브라우저에 남기는 초안의 모양을 둔다.
 *
 * ⚠ 단계가 채워졌는지는 커널의 `readReviewInfo` 와 같은 기준이다(성공 5 · 실패 3 케이스마다 말과 결과, 릴리스 노트, 영상은 비우거나 https).
 *    여기서 통과해도 커널이 다시 읽어 판정한다.
 * ⚠ 리뷰 계정은 초안에 넣지 않는다. 비밀번호가 브라우저 저장소에 남으면 안 된다.
 */
export const ReviewCase = Schema.Struct({ prompt: Schema.String, tool: Schema.String, expected: Schema.String });

export type ReviewCase = typeof ReviewCase.Type;

export interface ReviewForm
{
    readonly positive: ReadonlyArray<ReviewCase>;
    readonly negative: ReadonlyArray<ReviewCase>;
    readonly videoUrl: string;
    readonly releaseNotes: string;
    readonly account: string;
}

export const POSITIVE_CASES = 5;

export const NEGATIVE_CASES = 3;

const blankCases = (count: number): ReadonlyArray<ReviewCase> => Array.from({ length: count }, () => ({ prompt: "", tool: "", expected: "" }));

export const blankForm = (): ReviewForm => ({ positive: blankCases(POSITIVE_CASES), negative: blankCases(NEGATIVE_CASES), videoUrl: "", releaseNotes: "", account: "" });

export type StepId = "positive" | "negative" | "supporting" | "account";

export const REVIEW_STEPS: ReadonlyArray<{ readonly id: StepId; readonly label: string }> = [
    { id: "positive", label: "테스트 케이스" },
    { id: "negative", label: "실패 테스트 케이스" },
    { id: "supporting", label: "보조 자료" },
    { id: "account", label: "리뷰 계정" },
];

/** 케이스 하나에 말과 결과가 모두 적혔는가 */
export const caseFilled = (entry: ReviewCase): boolean => entry.prompt.trim() !== "" && entry.expected.trim() !== "";

const videoOk = (url: string): boolean => url.trim() === "" || url.trim().startsWith("https://");

/** 단계에 빠진 것이 있는가. 리뷰 계정은 고를 수 있어 빠지지 않는다 */
export const stepMissing = (form: ReviewForm, step: StepId): boolean =>
{
    switch (step)
    {
        case "positive":
            return !form.positive.every(caseFilled);
        case "negative":
            return !form.negative.every(caseFilled);
        case "supporting":
            return form.releaseNotes.trim() === "" || !videoOk(form.videoUrl);
        case "account":
            return false;
    }
};

/** 처음으로 빠진 것이 있는 단계. 다 채웠으면 없다 */
export const firstMissingStep = (form: ReviewForm): StepId | undefined => REVIEW_STEPS.find((step) => stepMissing(form, step.id))?.id;

/** 내기 창구(`POST /api/dev/versions/[id]/submit`)에 실을 본문. 앞뒤 빈칸을 걷고, 비운 도구 · 영상 · 계정은 싣지 않는다 */
export const submitBody = (form: ReviewForm) =>
{
    const trim = (cases: ReadonlyArray<ReviewCase>) => cases.map((entry) => ({ prompt: entry.prompt.trim(), expected: entry.expected.trim(), ...(entry.tool.trim() === "" ? {} : { tool: entry.tool.trim() }) }));
    const video = form.videoUrl.trim();
    const account = form.account.trim();

    return {
        review: { positive: trim(form.positive), negative: trim(form.negative), releaseNotes: form.releaseNotes.trim(), ...(video === "" ? {} : { videoUrl: video }) },
        ...(account === "" ? {} : { account }),
    };
};

export type FindingGroup = "metadata" | "skills" | "mcp" | "review";

export interface Finding
{
    readonly group: FindingGroup;
    /** 검사에서 온 것이면 그 이름 */
    readonly check?: string;
    readonly text: string;
    /** 참이면 고치기 전에는 내지 못한다 */
    readonly blocking: boolean;
}

export const FINDING_GROUPS: ReadonlyArray<{ readonly id: FindingGroup; readonly label: string }> = [
    { id: "metadata", label: "메타데이터" },
    { id: "skills", label: "스킬" },
    { id: "mcp", label: "MCP" },
    { id: "review", label: "리뷰 정보" },
];

const MCP_CHECKS: ReadonlyArray<string> = ["connector", "domain", "reachable", "annotations"];

const groupOf = (check: string): FindingGroup => (MCP_CHECKS.includes(check) ? "mcp" : check === "skills" ? "skills" : "metadata");

/** MCP 설정(커넥터 등록 · 도메인 확인 · 주소 · 도구 주석)이 모두 지났는가 */
export const mcpReady = (checks: ReadonlyArray<CheckView>): boolean => checks.filter((entry) => MCP_CHECKS.includes(entry.name)).every((entry) => entry.ok);

/** MCP 탭에 보일 검사 */
export const mcpChecks = (checks: ReadonlyArray<CheckView>): ReadonlyArray<CheckView> => checks.filter((entry) => MCP_CHECKS.includes(entry.name));

/**
 * 발견한 것. 걸린 검사는 모두 막는 것이고, 리뷰 정보가 덜 됐으면 그것도 막는 것이다. 데모 영상이 없으면 막지 않는 권고 하나를 단다.
 */
export const findingsOf = (checks: ReadonlyArray<CheckView>, form: ReviewForm): ReadonlyArray<Finding> =>
{
    const failed: ReadonlyArray<Finding> = checks
        .filter((entry) => !entry.ok)
        .map((entry) =>
        {
            const name = CHECK_NAMES[entry.name] ?? entry.name;

            return { group: groupOf(entry.name), check: entry.name, text: entry.detail === undefined ? `${name} 검사에 걸렸어요.` : `${name}: ${entry.detail}`, blocking: true };
        });
    const review: ReadonlyArray<Finding> = firstMissingStep(form) === undefined ? [] : [{ group: "review", text: "리뷰 정보가 덜 됐어요.", blocking: true }];
    const advice: ReadonlyArray<Finding> = form.videoUrl.trim() === "" ? [{ group: "review", text: "데모 영상을 붙이면 심사자가 쓰임새를 빨리 알아봐요.", blocking: false }] : [];

    return [...failed, ...review, ...advice];
};

/** 「발견한 것 복사」의 글. 무리마다 한 줄씩 */
export const findingsText = (findings: ReadonlyArray<Finding>): string =>
    FINDING_GROUPS
        .map((group) => ({ group, rows: findings.filter((entry) => entry.group === group.id) }))
        .filter((entry) => entry.rows.length > 0)
        .map((entry) => [`[${entry.group.label}]`, ...entry.rows.map((row) => `- ${row.blocking ? "(막음) " : ""}${row.text}`)].join("\n"))
        .join("\n\n");

/** 이 브라우저에 남기는 초안. 리뷰 계정은 빠진다 */
const Draft = Schema.Struct({
    positive: Schema.Array(ReviewCase),
    negative: Schema.Array(ReviewCase),
    videoUrl: Schema.String,
    releaseNotes: Schema.String,
});

export const draftKey = (versionId: string): string => `console.review-draft.${versionId}`;

export const draftOf = (form: ReviewForm): string => JSON.stringify({ positive: form.positive, negative: form.negative, videoUrl: form.videoUrl, releaseNotes: form.releaseNotes });

/** 남겨 둔 초안을 읽는다. 모양이 맞지 않거나 케이스 수가 다르면 빈 양식이다 */
export const formFromDraft = (raw: string | null): ReviewForm =>
{
    const parsed: unknown = (() =>
    {
        try
        {
            return JSON.parse(raw ?? "null");
        }
        catch
        {
            return null;
        }
    })();
    const decoded = Schema.decodeUnknownOption(Draft)(parsed);

    if (Option.isNone(decoded) || decoded.value.positive.length !== POSITIVE_CASES || decoded.value.negative.length !== NEGATIVE_CASES)
    {
        return blankForm();
    }

    return { ...decoded.value, account: "" };
};
