import { describe, expect, it } from "vitest";

import type { SkillFile } from "./skill";
import { REVIEW_TEXT_LIMIT, reviewOutcome, reviewPlan, settleReview, unreadableReview } from "./skill-review";

/**
 * 스킬 버전의 점검(2026-11-07). 리뷰어가 버전을 먼저 읽고, 에이전트의 제안은 지나면 서고 걸리면 사람이 정한다. 사람이 올린 버전은 경고만 받는다.
 */
const file = (path: string, mediaType = "text/markdown", size = 10): SkillFile => ({ path, size, sha256: "a".repeat(64), mediaType });
const NOW = "2026-11-07T00:00:00.000Z";

describe("읽을 것 나누기", () =>
{
    it("텍스트는 읽고, 그림은 이름만 넘기고, 그 밖의 바이너리는 읽지 못한 파일로 둔다", () =>
    {
        const plan = reviewPlan([file("SKILL.md"), file("run.sh", "text/plain"), file("logo.png", "image/png"), file("tool.bin", "application/octet-stream"), file("icon.svg", "image/svg+xml")]);

        expect(plan.text.map((each) => each.path)).toEqual(["SKILL.md", "run.sh"]);
        expect(plan.inert.map((each) => each.path)).toEqual(["logo.png"]);
        expect(plan.opaque.map((each) => each.path)).toEqual(["tool.bin", "icon.svg"]);
        expect(plan.overLimit).toBe(false);
    });

    it("텍스트가 모두 한도를 넘으면 다 읽지 못한 버전이다", () =>
    {
        expect(reviewPlan([file("SKILL.md", "text/markdown", REVIEW_TEXT_LIMIT), file("more.md", "text/markdown", 1)]).overLimit).toBe(true);
    });
});

describe("점검 결과 굳히기", () =>
{
    const files = [file("SKILL.md"), file("run.sh", "text/plain")];

    it("모델이 통과라 하고 걸린 것이 없으면 통과다", () =>
    {
        expect(settleReview(reviewPlan(files), { verdict: "passed", summary: "안전해요.", findings: [] }, files, "리뷰어", NOW)).toEqual({ status: "passed", summary: "안전해요.", findings: [], reviewer: "리뷰어", reviewedAt: NOW });
    });

    it("모델이 통과라 해도 high 로 걸린 것이 있으면 걸린 버전이다", () =>
    {
        expect(settleReview(reviewPlan(files), { verdict: "passed", summary: "대체로 괜찮아요.", findings: [{ path: "run.sh", severity: "high", reason: "키를 밖으로 보내요." }] }, files, "리뷰어", NOW).status).toBe("flagged");
        expect(settleReview(reviewPlan(files), { verdict: "passed", summary: "괜찮아요.", findings: [{ severity: "low", reason: "설명이 짧아요." }] }, files, "리뷰어", NOW).status).toBe("passed");
    });

    it("읽지 못한 파일이 있으면 모델의 답과 상관없이 다 읽지 못한 버전이고, 그 파일을 걸린 것으로 적는다", () =>
    {
        const withBinary = [...files, file("tool.bin", "application/octet-stream")];
        const review = settleReview(reviewPlan(withBinary), { verdict: "passed", summary: "안전해요.", findings: [] }, withBinary, "리뷰어", NOW);

        expect(review.status).toBe("unreadable");
        expect(review.findings).toEqual([{ path: "tool.bin", severity: "medium", reason: "텍스트가 아닌 파일이라 읽지 못했어요." }]);
        expect(unreadableReview(reviewPlan(withBinary), withBinary, "리뷰어", NOW).status).toBe("unreadable");
    });

    it("버전에 없는 경로를 가리킨 걸린 것은 경로를 떼고 버전 전체의 것으로 둔다", () =>
    {
        expect(settleReview(reviewPlan(files), { verdict: "flagged", summary: "걸렸어요.", findings: [{ path: "../etc/passwd", severity: "medium", reason: "이상해요." }] }, files, "리뷰어", NOW).findings).toEqual([{ severity: "medium", reason: "이상해요." }]);
    });
});

describe("점검이 버전에 하는 일", () =>
{
    it("제안이 지나면 곧바로 서고, 걸리거나 다 읽지 못하면 사람이 정하며, 이미 정한 버전은 경고로만 보인다", () =>
    {
        expect(reviewOutcome({ status: "proposed" }, { status: "passed" })).toBe("approve");
        expect(reviewOutcome({ status: "proposed" }, { status: "flagged" })).toBe("hold");
        expect(reviewOutcome({ status: "proposed" }, { status: "unreadable" })).toBe("hold");
        expect(reviewOutcome({ status: "approved" }, { status: "flagged" })).toBe("note");
        expect(reviewOutcome({ status: "rejected" }, { status: "passed" })).toBe("note");
    });
});
