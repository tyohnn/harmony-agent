import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { openFindings, parseReview, resolveFinding } from "./review.mjs";

const stamp = { fingerprint: "abc", recordedAt: "2026-10-31T10:00:00.000Z" };
const ask = {
    mark: "△",
    where: "apps/web/src/x.ts:3",
    finding: "질의가 두 번 실행된다",
    question: "질의를 하나로 합칠까요?",
    options: [{ label: "합친다", consequence: "10줄을 고쳐요" }, { label: "둔다", consequence: "그대로예요" }],
    recommended: 0,
};

describe("리뷰 기록", () =>
{
    it("지적마다 1부터 번호를 붙이고 ✗ 와 △ 밖의 표시는 거절한다", () =>
    {
        const review = parseReview("convention", { findings: [{ mark: "✗", where: "a.ts:1", finding: "판정이 액션 안에 있다" }, ask] }, stamp);

        assert.deepEqual(review.findings.map((finding) => [finding.no, finding.mark]), [[1, "✗"], [2, "△"]]);
        assert.throws(() => parseReview("convention", { findings: [{ mark: "?", where: "a.ts:1", finding: "x" }] }, stamp), /mark 는/);
    });

    it("정하지 않은 △ 는 질문과 선택지 둘 이상과 선택지 안의 추천이 있어야 받는다", () =>
    {
        assert.throws(() => parseReview("convention", { findings: [{ ...ask, options: [ask.options[0]] }] }, stamp), /options 는 둘에서 넷/);
        assert.throws(() => parseReview("convention", { findings: [{ ...ask, recommended: 2 }] }, stamp), /recommended/);
        assert.throws(() => parseReview("convention", { findings: [{ ...ask, question: "" }] }, stamp), /question/);
    });

    it("이미 처리한 △ 는 질문 없이 받는다", () =>
    {
        const review = parseReview("convention", { findings: [{ mark: "△", where: "a.ts:1", finding: "x", resolution: "수정(1a2b3c)" }] }, stamp);

        assert.equal(openFindings(review).length, 0);
    });

    it("「해당 없음」은 이유가 있어야 받는다", () =>
    {
        assert.equal(parseReview("ux-writing", { notApplicable: "바뀐 화면 문구가 없다" }, stamp).notApplicable, "바뀐 화면 문구가 없다");
        assert.throws(() => parseReview("ux-writing", { notApplicable: " " }, stamp), /notApplicable/);
    });

    it("모르는 리뷰어는 거절한다", () =>
    {
        assert.throws(() => parseReview("someone", { findings: [] }, stamp), /모르는 리뷰어/);
    });

    it("처리하면 그 지적에만 처리 내용이 붙고 없는 번호는 거절한다", () =>
    {
        const review = parseReview("convention", { findings: [{ mark: "✗", where: "a.ts:1", finding: "x" }, ask] }, stamp);
        const resolved = resolveFinding(review, 1, "수정(1a2b3c)");

        assert.deepEqual(openFindings(resolved).map((finding) => finding.no), [2]);
        assert.throws(() => resolveFinding(review, 9, "수정"), /9번 지적이 없어요/);
    });
});
