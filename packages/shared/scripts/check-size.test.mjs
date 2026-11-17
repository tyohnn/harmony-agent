import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { countLines, judge, NEW_FILE_LIMIT, prune } from "./check-size.mjs";

/** 파일 이름 → 줄 수. 디스크 대신 이 표를 넘겨 판정 규칙만 확인한다 */
const lines = (entries) => new Map(Object.entries(entries));

describe("판정", () =>
{
    it("예외 목록에 없는 새 파일이 500줄을 넘으면 실패한다", () =>
    {
        const problems = judge(lines({ "apps/admin/src/a.ts": NEW_FILE_LIMIT + 1 }), {});

        assert.equal(problems.length, 1);
        assert.match(problems[0], /apps\/admin\/src\/a\.ts/);
    });

    it("예외 목록에 없는 파일이 500줄이면 통과한다", () =>
    {
        assert.deepEqual(judge(lines({ "apps/admin/src/a.ts": NEW_FILE_LIMIT }), {}), []);
    });

    it("예외 목록에 있는 파일이 예외 목록보다 길어지면 실패한다", () =>
    {
        const problems = judge(lines({ "apps/admin/src/deals.ts": 1721 }), { "apps/admin/src/deals.ts": 1720 });

        assert.equal(problems.length, 1);
        assert.match(problems[0], /1720/);
    });

    it("예외 목록에 있는 파일이 예외 목록과 같으면 통과한다", () =>
    {
        assert.deepEqual(judge(lines({ "apps/admin/src/deals.ts": 1720 }), { "apps/admin/src/deals.ts": 1720 }), []);
    });

    it("예외 목록에 있는 파일이 줄었으면 예외 목록을 깎으라고 실패한다", () =>
    {
        const problems = judge(lines({ "apps/admin/src/deals.ts": 900 }), { "apps/admin/src/deals.ts": 1720 });

        assert.equal(problems.length, 1);
        assert.match(problems[0], /--write/);
    });

    it("삭제된 파일이 예외 목록에 남아 있으면 실패한다", () =>
    {
        const problems = judge(lines({}), { "apps/admin/src/gone.ts": 800 });

        assert.equal(problems.length, 1);
        assert.match(problems[0], /--write/);
    });
});

describe("예외 목록 깎기", () =>
{
    it("줄어든 값만 깎고 늘어난 값은 그대로 둔다", () =>
    {
        const next = prune(
            lines({ "a.ts": 900, "b.ts": 1300 }),
            { "a.ts": 1000, "b.ts": 1200 },
        );

        assert.deepEqual(next, { "a.ts": 900, "b.ts": 1200 });
    });

    it("새 파일은 예외 목록에 넣지 않는다", () =>
    {
        assert.deepEqual(prune(lines({ "new.ts": 900 }), {}), {});
    });

    it("500줄 이하로 줄었거나 삭제된 파일은 예외 목록에서 뺀다", () =>
    {
        const next = prune(lines({ "small.ts": NEW_FILE_LIMIT }), { "small.ts": 700, "gone.ts": 800 });

        assert.deepEqual(next, {});
    });
});

describe("줄 세기", () =>
{
    it("마지막 줄바꿈 뒤의 빈 줄은 세지 않는다", () =>
    {
        assert.equal(countLines("a\nb\n"), 2);
        assert.equal(countLines("a\nb"), 2);
        assert.equal(countLines(""), 0);
    });
});
