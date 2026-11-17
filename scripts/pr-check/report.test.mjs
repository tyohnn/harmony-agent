import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { renderReport } from "./report.mjs";
import { parseReview } from "./review.mjs";

const fingerprint = "f1";
const stamp = { fingerprint, recordedAt: "2026-10-31T10:00:00.000Z" };
const passing = [
    { name: "typecheck", state: "pass", seconds: 22, detail: "20/20 작업 통과" },
    { name: "test", state: "pass", seconds: 30, detail: "18/18 작업 통과" },
    { name: "vercel build", state: "pass", seconds: 0, detail: "이 저장소는 Vercel 을 쓰지 않음(config.vercel 이 없음)" },
];
const clean = {
    convention: parseReview("convention", { findings: [] }, stamp),
    security: parseReview("security", { findings: [] }, stamp),
    "security-review": parseReview("security-review", { findings: [] }, stamp),
    "ux-writing": parseReview("ux-writing", { notApplicable: "바뀐 화면 문구가 없다" }, stamp),
};
const ask = {
    mark: "△",
    where: "apps/web/src/x.ts:3",
    finding: "질의가 두 번 실행된다",
    question: "질의를 하나로 합칠까요?",
    options: [{ label: "합친다", consequence: "10줄을 고쳐요" }, { label: "둔다", consequence: "그대로예요" }],
    recommended: 1,
    why: "이 PR 범위 밖이에요",
};
const render = ({ checks = passing, reviews = clean, result = {} } = {}) => renderReport({ result: { base: "origin/main", checks, ...result }, reviews, fingerprint });
const title = (html) => html.match(/<h1 class="(\w+)">([^<]+)<\/h1>/).slice(1);

describe("pr:check 보고서", () =>
{
    it("기계 점검이 모두 통과하고 리뷰어가 모두 같은 코드를 보고 남은 지적이 없으면 「모두 통과했어요」다", () =>
    {
        assert.deepEqual(title(render()), ["ok", "모두 통과했어요"]);
    });

    it("실패한 칸이 하나라도 있으면 「고칠 것이 있어요」이고 맨 위에 그 칸의 이름이 선다", () =>
    {
        const html = render({ checks: [...passing, { name: "e2e", state: "fail", seconds: 90, detail: "1 실패" }] });

        assert.deepEqual(title(html), ["bad", "고칠 것이 있어요"]);
        assert.match(html, /실패한 점검 1개: e2e/);
    });

    it("처리하지 않은 ✗ 가 하나라도 있으면 「고칠 것이 있어요」다", () =>
    {
        const reviews = { ...clean, convention: parseReview("convention", { findings: [{ mark: "✗", where: "a.ts:1", finding: "판정이 액션 안에 있다" }] }, stamp) };

        assert.deepEqual(title(render({ reviews })), ["bad", "고칠 것이 있어요"]);
    });

    it("정하지 않은 △ 는 추천이 선택된 선택지 카드로 서고 맨 위에 「push 전에 정할 것」을 센다", () =>
    {
        const html = render({ reviews: { ...clean, convention: parseReview("convention", { findings: [ask] }, stamp) } });

        assert.deepEqual(title(html), ["warn", "확인할 것이 있어요"]);
        assert.match(html, /push 전에 정할 것 1개/);
        assert.match(html, /value="1" data-label="둔다" checked/);
        assert.doesNotMatch(html, /value="0" data-label="합친다" checked/);
        assert.match(html, /Claude에게 보내기/);
    });

    it("기록이 없는 리뷰어는 빈칸이 아니라 「기록 없음」으로 서고 확인할 것에 든다", () =>
    {
        const { security: _security, ...rest } = clean;
        const html = render({ reviews: rest });

        assert.match(html, /보안 리뷰어.*?기록 없음/s);
        assert.match(html, /기록이 없거나 깨진 리뷰어 1명/);
    });

    it("「해당 없음」으로 남긴 리뷰어는 이유와 함께 흐리게 서고 확인할 것에 들지 않는다", () =>
    {
        const html = render();

        assert.match(html, /badge muted">해당 없음<\/span><\/td><td>바뀐 화면 문구가 없다/);
        assert.doesNotMatch(html, /class="alerts"/);
    });

    it("깨진 기록은 「기록이 깨짐」으로 서고 확인할 것에 든다", () =>
    {
        const html = render({ reviews: { ...clean, security: { reviewer: "security", broken: "JSON 을 읽지 못했어요" } } });

        assert.match(html, /보안 리뷰어.*?기록이 깨짐.*?JSON 을 읽지 못했어요/s);
        assert.match(html, /기록이 없거나 깨진 리뷰어 1명/);
    });

    it("검토한 뒤 코드가 바뀐 리뷰는 메모와 맨 위에 알린다", () =>
    {
        const html = render({ reviews: { ...clean, convention: parseReview("convention", { findings: [] }, { ...stamp, fingerprint: "old" }) } });

        assert.match(html, /검토한 뒤 코드가 바뀌었어요/);
        assert.match(html, /검토한 뒤 코드가 바뀐 리뷰 1개/);
    });

    it("기계 점검 뒤 코드가 바뀌었으면 다시 실행하라고 알린다", () =>
    {
        assert.match(render({ result: { fingerprint: "old" } }), /pr:check를 다시 돌려 주세요/);
    });

    it("못 실행한 칸은 이유와 함께 서고 맨 위에 그 이름이 남는다", () =>
    {
        const html = render({ checks: [...passing, { name: "e2e", state: "skipped", detail: "도커가 없다" }] });

        assert.match(html, /못 돌림<\/span><\/td><td class="num">—<\/td><td>도커가 없다/);
        assert.match(html, /못 실행한 점검 1개: e2e/);
    });

    it("「남의 빨강」은 통과로 치지 않고 「확인할 것이 있어요」로 그 이름을 맨 위에 세운다", () =>
    {
        const html = render({ checks: [...passing.filter((check) => check.name !== "e2e"), { name: "e2e", state: "foreign", detail: "main 에서도 빨갛다" }] });

        assert.deepEqual(title(html), ["warn", "확인할 것이 있어요"]);
        assert.match(html, /남의 빨강 1개: e2e/);
    });

    it("이 저장소가 쓰지 않는 칸은 통과가 아니라 해당 없음으로 흐리게 선다", () =>
    {
        assert.match(render(), /vercel build<\/th><td><span class="badge muted">해당 없음/);
    });

    it("처리한 지적은 처리 내용과 함께 접힌 목록으로 간다", () =>
    {
        const html = render({ reviews: { ...clean, convention: parseReview("convention", { findings: [{ mark: "✗", where: "a.ts:1", finding: "x", resolution: "수정(1a2b3c)" }] }, stamp) } });

        assert.deepEqual(title(html), ["ok", "모두 통과했어요"]);
        assert.match(html, /<summary>처리한 것 1<\/summary>.*badge muted">수정<.*수정\(1a2b3c\)/s);
    });

    it("리뷰 내용과 점검 내용의 HTML 은 글자로 바꿔 넣는다", () =>
    {
        const html = render({
            checks: [{ name: "test", state: "fail", detail: "<img src=x onerror=alert(1)>" }],
            reviews: { ...clean, convention: parseReview("convention", { findings: [{ mark: "✗", where: "a.ts:1", finding: "<script>alert(1)</script>" }] }, stamp) },
        });

        assert.doesNotMatch(html, /<img src=x/);
        assert.doesNotMatch(html, /<script>alert/);
        assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    });

    it("e2e 스크린숏은 턴과 앞뒤 버튼을 단 슬라이드로 서고 실패한 것은 표시가 붙는다", () =>
    {
        const shots = [{ src: "data:image/png;base64,AAA", caption: "web · 쪽지-찾기", failed: true }, { src: "data:image/png;base64,BBB", caption: "web · 팀", failed: false }];
        const html = renderReport({ result: { base: "origin/main", checks: passing }, reviews: clean, shots, fingerprint });

        assert.match(html, /id="shot-1".*1 \/ 2 <a href="#shot-2"/s);
        assert.match(html, /slide failed" id="shot-1"/);
        assert.doesNotMatch(html, /slide failed" id="shot-2"/);
    });

    it("실패만 다시 실행된 앱이 있으면 사진이 다시 실행된 검사의 것뿐이라고 그 앱만 들어 알린다", () =>
    {
        const shots = [{ src: "data:image/png;base64,AAA", caption: "agent · 대화", failed: false }];
        const plan = (name, onlyLastFailed) => ({ name, mode: "full", reason: "앱 설정이 바뀜", specs: [{ file: "apps/x/e2e/a.spec.ts", why: "앱 설정이 바뀜" }], skipped: [], total: 1, onlyLastFailed });
        const note = (e2e) => renderReport({ result: { base: "origin/main", checks: passing, e2e }, reviews: clean, shots, fingerprint })
            .match(/data-slot="rerun-note">([^<]*)</)?.[1];

        assert.equal(note([plan("@os-playground/web", false), plan("@os-playground/agent", false)]), undefined);
        assert.match(note([plan("@os-playground/web", false), plan("@os-playground/agent", true)]), /^실패만 다시 실행된 앱: @os-playground\/agent\. /);
    });
});

