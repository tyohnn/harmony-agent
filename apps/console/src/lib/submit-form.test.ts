import { describe, expect, it } from "vitest";

import { blankForm, draftOf, findingsOf, findingsText, firstMissingStep, formFromDraft, mcpReady, stepMissing, submitBody, type ReviewForm } from "./submit-form";

const filled = (): ReviewForm => ({
    ...blankForm(),
    positive: blankForm().positive.map((_, index) => ({ prompt: `말 ${index}`, tool: index === 0 ? " list_cards " : "", expected: `결과 ${index}` })),
    negative: blankForm().negative.map((_, index) => ({ prompt: `실패 말 ${index}`, tool: "", expected: `실패 결과 ${index}` })),
    releaseNotes: "첫 버전이에요.",
});

describe("리뷰 정보의 단계", () =>
{
    it("빈 양식은 테스트 케이스부터 빠졌고, 리뷰 계정은 비워도 빠지지 않는다", () =>
    {
        expect(firstMissingStep(blankForm())).toBe("positive");
        expect(stepMissing(blankForm(), "account")).toBe(false);
    });

    it("케이스마다 말과 결과를 다 적고 릴리스 노트를 쓰면 빠진 단계가 없다", () =>
    {
        expect(firstMissingStep(filled())).toBeUndefined();
    });

    it("영상 주소가 https 가 아니면 보조 자료가 빠진 것이다", () =>
    {
        expect(stepMissing({ ...filled(), videoUrl: "http://example.com" }, "supporting")).toBe(true);
        expect(stepMissing({ ...filled(), videoUrl: "https://example.com/demo" }, "supporting")).toBe(false);
    });

    it("내기 본문은 빈칸을 걷고 비운 도구 · 영상 · 계정을 싣지 않는다", () =>
    {
        const body = submitBody(filled());

        expect(body.review.positive[0]).toEqual({ prompt: "말 0", expected: "결과 0", tool: "list_cards" });
        expect(body.review.positive[1]).toEqual({ prompt: "말 1", expected: "결과 1" });
        expect("videoUrl" in body.review).toBe(false);
        expect("account" in body).toBe(false);
        expect(submitBody({ ...filled(), account: " a / b " }).account).toBe("a / b");
    });
});

describe("발견한 것", () =>
{
    it("걸린 검사는 무리에 나뉘어 막는 것이 되고, 데모 영상이 없으면 막지 않는 권고가 붙는다", () =>
    {
        const found = findingsOf([{ name: "domain", ok: false }, { name: "privacy", ok: false, detail: "주소가 없어요" }, { name: "skills", ok: true }], filled());

        expect(found.map((entry) => [entry.group, entry.blocking])).toEqual([["mcp", true], ["metadata", true], ["review", false]]);
        expect(found[1]?.text).toBe("처리방침: 주소가 없어요");
    });

    it("리뷰 정보가 덜 됐으면 막는 것이 하나 선다", () =>
    {
        expect(findingsOf([], blankForm()).filter((entry) => entry.blocking).map((entry) => entry.group)).toEqual(["review"]);
    });

    it("MCP 설정은 커넥터 · 도메인 · 주소 · 주석만 본다", () =>
    {
        expect(mcpReady([{ name: "privacy", ok: false }, { name: "domain", ok: true }])).toBe(true);
        expect(mcpReady([{ name: "annotations", ok: false }])).toBe(false);
    });

    it("복사하는 글은 무리마다 머리를 달고 막는 것을 표시한다", () =>
    {
        expect(findingsText(findingsOf([{ name: "support", ok: false }], { ...filled(), videoUrl: "https://v" }))).toBe("[메타데이터]\n- (막음) 지원 창구 검사에 걸렸어요.");
    });
});

describe("초안", () =>
{
    it("리뷰 계정은 초안에 남기지 않고, 되읽으면 나머지가 그대로다", () =>
    {
        const draft = draftOf({ ...filled(), account: "secret" });

        expect(draft).not.toContain("secret");
        expect(formFromDraft(draft)).toEqual({ ...filled(), account: "" });
    });

    it("모양이 다르거나 읽지 못하는 초안은 빈 양식이다", () =>
    {
        expect(formFromDraft(null)).toEqual(blankForm());
        expect(formFromDraft("{")).toEqual(blankForm());
        expect(formFromDraft(JSON.stringify({ ...filled(), positive: [] }))).toEqual(blankForm());
    });
});
