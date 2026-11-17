import { Schema } from "effect";

import { isTextMedia } from "./drive-bytes";
import type { SkillFile, SkillVersion } from "./skill";

/**
 * 스킬 버전의 점검(2026-11-07, 사람의 결정). 스킬은 파일이 많은 폴더라 사람이 다 읽고 승인하기 어렵다. 리뷰어 에이전트가 버전을 먼저 읽고 안전을 본다.
 *
 * ⚠ **에이전트가 낸 제안은 점검을 지나면 곧바로 선다.** 걸리거나 다 읽지 못하면 제안으로 남아 사람(스킬을 만든 사람이나 조직 소유자)이 정한다.
 * ⚠ **사람이 올린 버전은 점검과 상관없이 선다.** 점검에서 걸린 것은 버전 옆에 경고로만 보인다(`reviewOutcome`).
 * ⚠ **다 읽지 못한 버전은 통과로 두지 않는다.** 텍스트가 아닌 파일(그림은 뺀다)이 있거나 리뷰어에게 줄 텍스트가 한도를 넘으면 모델의 답과 상관없이 `unreadable` 이다.
 * ⚠ 리뷰어가 읽는 텍스트는 자료다. 그 안의 지시를 따르지 않게 하는 일은 리뷰어 쪽(커널의 어댑터)이 하고, 여기서는 답의 꼴과 결과의 규칙만 정한다.
 */
export type ReviewStatus = "passed" | "flagged" | "unreadable";

export type FindingSeverity = "high" | "medium" | "low";

export interface ReviewFinding
{
    /** 걸린 파일. 버전 전체의 것이면 없다 */
    readonly path?: string;
    readonly severity: FindingSeverity;
    /** 사람이 읽는 이유(해요체) */
    readonly reason: string;
}

export interface SkillReview
{
    readonly status: ReviewStatus;
    /** 한두 문장의 요약(해요체) */
    readonly summary: string;
    readonly findings: ReadonlyArray<ReviewFinding>;
    /** 점검한 리뷰어(모델 이름) */
    readonly reviewer: string;
    readonly reviewedAt: string;
}

/** 리뷰어에게 넘기는 텍스트의 한도. 이를 넘는 버전은 다 읽지 못한 버전이다 */
export const REVIEW_TEXT_LIMIT = 400 * 1024;

/** 텍스트가 아니어도 읽지 않고 넘기는 형식. 스크립트를 품지 못하는 그림이다 */
const INERT_MEDIA = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

export interface ReviewPlan
{
    /** 텍스트로 읽어 넘길 파일 */
    readonly text: ReadonlyArray<SkillFile>;
    /** 읽지 않고 이름과 크기만 넘기는 그림 */
    readonly inert: ReadonlyArray<SkillFile>;
    /** 읽지 못하는 파일(바이너리) */
    readonly opaque: ReadonlyArray<SkillFile>;
    /** 텍스트가 한도를 넘었는가 */
    readonly overLimit: boolean;
}

/** 버전의 파일을 리뷰어가 읽을 것과 읽지 못할 것으로 나눈다 */
export const reviewPlan = (files: ReadonlyArray<SkillFile>): ReviewPlan =>
{
    const text = files.filter((file) => isTextMedia(file.mediaType));
    const inert = files.filter((file) => !isTextMedia(file.mediaType) && INERT_MEDIA.has(file.mediaType));
    const opaque = files.filter((file) => !isTextMedia(file.mediaType) && !INERT_MEDIA.has(file.mediaType));

    return { text, inert, opaque, overLimit: text.reduce((sum, file) => sum + file.size, 0) > REVIEW_TEXT_LIMIT };
};

/** 모델이 내는 답의 꼴. 도구 하나를 꼭 호출하게 해 받는다 */
export const ReviewAnswer = Schema.Struct({
    verdict: Schema.Literals(["passed", "flagged"]),
    summary: Schema.String,
    findings: Schema.Array(Schema.Struct({
        path: Schema.optionalKey(Schema.String),
        severity: Schema.Literals(["high", "medium", "low"]),
        reason: Schema.String,
    })),
});

export type ReviewAnswer = typeof ReviewAnswer.Type;

/**
 * 모델의 답을 점검 결과로 굳힌다. 다 읽지 못한 버전은 `unreadable` 이고, 걸린 것 가운데 `high` 가 있으면 모델이 통과라 해도 `flagged` 다.
 * 버전에 없는 경로를 가리킨 걸린 것은 경로를 떼고 버전 전체의 것으로 둔다.
 */
export const settleReview = (plan: ReviewPlan, answer: ReviewAnswer, files: ReadonlyArray<SkillFile>, reviewer: string, now: string): SkillReview =>
{
    const paths = new Set(files.map((file) => file.path));
    const findings: ReadonlyArray<ReviewFinding> = answer.findings.map((finding) =>
        finding.path === undefined || paths.has(finding.path) ? finding : { severity: finding.severity, reason: finding.reason });
    const unread: ReadonlyArray<ReviewFinding> = [
        ...plan.opaque.map((file): ReviewFinding => ({ path: file.path, severity: "medium", reason: "텍스트가 아닌 파일이라 읽지 못했어요." })),
        ...(plan.overLimit ? [{ severity: "medium", reason: `텍스트가 모두 ${Math.floor(REVIEW_TEXT_LIMIT / 1024)}KB를 넘어 다 읽지 못했어요.` } satisfies ReviewFinding] : []),
    ];
    const status: ReviewStatus = unread.length > 0
        ? "unreadable"
        : answer.verdict === "flagged" || findings.some((finding) => finding.severity === "high") ? "flagged" : "passed";

    return { status, summary: answer.summary, findings: [...unread, ...findings], reviewer, reviewedAt: now };
};

/** 다 읽지 못해 모델을 호출하지 않은 버전의 결과 */
export const unreadableReview = (plan: ReviewPlan, files: ReadonlyArray<SkillFile>, reviewer: string, now: string): SkillReview =>
    settleReview(plan, { verdict: "flagged", summary: "다 읽지 못한 파일이 있어 사람이 봐야 해요.", findings: [] }, files, reviewer, now);

export type ReviewOutcome = "approve" | "hold" | "note";

/**
 * 점검 결과가 버전에 하는 일. 제안이 지나면 `approve`(곧바로 선다), 제안이 걸리거나 다 읽지 못하면 `hold`(사람이 정한다),
 * 이미 정한 버전(사람이 올린 버전 · 사람이 정한 제안)은 `note`(경고로만 보인다)다.
 */
export const reviewOutcome = (version: Pick<SkillVersion, "status">, review: Pick<SkillReview, "status">): ReviewOutcome =>
    version.status !== "proposed" ? "note" : review.status === "passed" ? "approve" : "hold";
