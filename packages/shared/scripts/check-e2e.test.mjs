import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { countTests, judgeE2e, raisedWithoutWhy, shrinkBudget } from "./check-e2e.mjs";

/** 스펙 경로 → 지금 수. 디스크 대신 이 표를 넘겨 판정 규칙만 잰다 */
const counts = (entries) => new Map(Object.entries(entries));

describe("테스트 세기", () =>
{
    it("test 와 only · skip · fixme 를 하나씩 세고 묶음과 준비는 세지 않는다", () =>
    {
        const text = `
test.describe("묶음", () =>
{
    test.beforeEach(async () => {});
    test("하나", async () => { await test.step("단계", async () => {}); });
    test.only("둘", async () => {});
    test.skip("셋", async () => {});
    test.fixme("넷", async () => {});
});`;

        assert.equal(countTests(text), 4);
    });

    it("주석 속의 test( 와 다른 이름 뒤의 test( 는 세지 않는다", () =>
    {
        const text = `
// test("주석", ...)
/* test("덩어리 주석", ...) */
contest("이름", () => {});
page.test("메서드", () => {});
test("진짜", async () => { await page.goto("https://example.test/a"); });`;

        assert.equal(countTests(text), 1);
    });
});

describe("판정", () =>
{
    it("예외 목록과 같으면 통과한다", () =>
    {
        assert.deepEqual(judgeE2e(counts({ "apps/web/e2e/a.spec.ts": 3 }), { "apps/web/e2e/a.spec.ts": { tests: 3 } }), []);
    });

    it("스펙의 테스트가 예외 목록보다 많으면 실패한다", () =>
    {
        const errors = judgeE2e(counts({ "apps/web/e2e/a.spec.ts": 4 }), { "apps/web/e2e/a.spec.ts": { tests: 3 } });

        assert.equal(errors.length, 1);
        assert.match(errors[0], /3 → 4/);
    });

    it("예외 목록에 없는 새 스펙은 실패한다", () =>
    {
        const errors = judgeE2e(counts({ "apps/web/e2e/new.spec.ts": 1 }), {});

        assert.equal(errors.length, 1);
        assert.match(errors[0], /새 스펙/);
    });

    it("예외 목록보다 줄었으면 --write 로 예외 목록을 줄이라고 실패한다", () =>
    {
        const errors = judgeE2e(counts({ "apps/web/e2e/a.spec.ts": 2 }), { "apps/web/e2e/a.spec.ts": { tests: 3 } });

        assert.equal(errors.length, 1);
        assert.match(errors[0], /--write/);
    });

    it("예외 목록에 있는데 스펙이 사라졌으면 실패한다", () =>
    {
        const errors = judgeE2e(counts({}), { "apps/web/e2e/gone.spec.ts": { tests: 1 } });

        assert.equal(errors.length, 1);
        assert.match(errors[0], /스펙이 없다/);
    });

    it("손으로 늘린 줄의 why 가 비었으면 실패한다", () =>
    {
        const errors = judgeE2e(counts({ "apps/web/e2e/a.spec.ts": 4 }), { "apps/web/e2e/a.spec.ts": { tests: 4, why: " " } });

        assert.equal(errors.length, 1);
        assert.match(errors[0], /why/);
    });
});

describe("예외 목록 줄이기", () =>
{
    it("줄어든 스펙만 낮추고 사라진 스펙을 삭제하며, 늘어난 스펙과 새 스펙은 그대로 둔다", () =>
    {
        const next = shrinkBudget(
            counts({ "a.spec.ts": 2, "b.spec.ts": 5, "new.spec.ts": 1 }),
            { "a.spec.ts": { tests: 3 }, "b.spec.ts": { tests: 4, why: "이유" }, "gone.spec.ts": { tests: 1 } },
        );

        assert.deepEqual(next, { "a.spec.ts": { tests: 2 }, "b.spec.ts": { tests: 4, why: "이유" } });
    });
});

describe("기준 브랜치와 견준 늘린 줄", () =>
{
    it("수를 늘렸거나 새로 더한 줄에 why 가 없으면 그 스펙을 답한다", () =>
    {
        const before = { "a.spec.ts": { tests: 3 }, "b.spec.ts": { tests: 2 } };
        const now = { "a.spec.ts": { tests: 4 }, "b.spec.ts": { tests: 2 }, "new.spec.ts": { tests: 1 } };

        assert.deepEqual(raisedWithoutWhy(before, now), ["a.spec.ts", "new.spec.ts"]);
    });

    it("늘린 줄에 why 가 있거나 줄였으면 답하지 않는다", () =>
    {
        const before = { "a.spec.ts": { tests: 3 }, "b.spec.ts": { tests: 2 } };
        const now = { "a.spec.ts": { tests: 4, why: "끌어놓기는 브라우저에서만 보인다" }, "b.spec.ts": { tests: 1 } };

        assert.deepEqual(raisedWithoutWhy(before, now), []);
    });

    it("옮긴 스펙은 옛 경로의 수와 견주고 수가 같으면 답하지 않는다", () =>
    {
        const before = { "apps/old/e2e/a.spec.ts": { tests: 3 }, "apps/old/e2e/b.spec.ts": { tests: 2 } };
        const now = { "apps/new/e2e/a.spec.ts": { tests: 3 }, "apps/new/e2e/b.spec.ts": { tests: 3 } };
        const renamed = new Map([["apps/new/e2e/a.spec.ts", "apps/old/e2e/a.spec.ts"], ["apps/new/e2e/b.spec.ts", "apps/old/e2e/b.spec.ts"]]);

        assert.deepEqual(raisedWithoutWhy(before, now, renamed), ["apps/new/e2e/b.spec.ts"]);
    });

    it("기준 브랜치에 예외 목록이 없으면 견주지 않는다", () =>
    {
        assert.deepEqual(raisedWithoutWhy(undefined, { "a.spec.ts": { tests: 3 } }), []);
    });
});
