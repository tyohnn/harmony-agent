import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { changedLines, seedTargets } from "./seed-reach.mjs";

const lines = (...numbers) => new Set(numbers);
const NONE = new Set();

describe("changedLines", () =>
{
    it("diff 의 hunk 헤더에서 삭제한 줄과 더한 줄의 번호를 읽는다", () =>
    {
        const diff = [
            "diff --git a/supabase/seeds/a.sql b/supabase/seeds/a.sql",
            "@@ -3,2 +3 @@ insert into crm.deal",
            "-  ('a'),",
            "-  ('b'),",
            "+  ('c'),",
            "@@ -10,0 +11,2 @@",
            "+  ('d'),",
            "+  ('e'),",
        ].join("\n");

        const { removed, added } = changedLines(diff);

        assert.deepEqual([...removed], [3, 4]);
        assert.deepEqual([...added], [3, 11, 12]);
    });
});

describe("seedTargets", () =>
{
    const deals = [
        "-- 딜 셋",
        "insert into crm.deal (id, name) values",
        "  (1, 'a'),",
        "  (2, 'b');",
        "",
        "insert into ops.activity (id) values (1);",
    ].join("\n");

    it("값 한 줄을 고치면 그 줄이 든 문이 쓰는 표만 돌려준다", () =>
    {
        assert.deepEqual(seedTargets({ before: deals, after: deals, removed: lines(3), added: lines(3) }).tables, ["crm.deal"]);
    });

    it("문 바깥의 주석만 고치면 닿는 표가 없다", () =>
    {
        assert.deepEqual(seedTargets({ before: deals, after: deals, removed: lines(1), added: lines(1) }).tables, []);
    });

    it("삭제한 줄은 옛 파일의 문에서 찾는다", () =>
    {
        const after = deals.split("\n").slice(0, 5).join("\n");

        assert.deepEqual(seedTargets({ before: deals, after, removed: lines(6), added: NONE }).tables, ["ops.activity"]);
    });

    it("행을 고치거나 삭제하는 표는 따로 돌려준다. 그 표의 자식 표가 외래 키로 함께 바뀔 수 있다", () =>
    {
        const mixed = "insert into crm.deal (id) values (1);\nupdate crm.contract set x = 1;\ndelete from ops.activity;";

        assert.deepEqual(seedTargets({ before: mixed, after: mixed, removed: lines(1, 2, 3), added: lines(1, 2, 3) }), {
            tables: ["crm.contract", "crm.deal", "ops.activity"],
            updated: ["crm.contract"],
            deleted: ["ops.activity"],
        });
    });

    it("새 파일은 모든 문을 센다", () =>
    {
        assert.deepEqual(seedTargets({ before: undefined, after: deals, removed: NONE, added: lines(1, 2, 3, 4, 5, 6) }).tables, ["crm.deal", "ops.activity"]);
    });

    it("문자열과 달러 인용 속의 글자는 표로 읽지 않는다", () =>
    {
        const skill = [
            "insert into agent.skill_file (path, body) values",
            "  ('a.md', $md$",
            "update legal.task set x = 1;",
            "$md$),",
            "  ('b.md', 'delete from org.account');",
        ].join("\n");

        assert.deepEqual(seedTargets({ before: skill, after: skill, removed: lines(3), added: lines(3) }).tables, ["agent.skill_file"]);
    });

    it("do 블록 안의 달러 인용 문자열도 표로 읽지 않는다", () =>
    {
        const block = "do $$\nbegin\n  bodies := array[$md$\nupdate the ledger\n$md$];\n  insert into agent.skill_file (body) select unnest(bodies);\nend\n$$;";

        assert.deepEqual(seedTargets({ before: block, after: block, removed: lines(4), added: lines(4) }).tables, ["agent.skill_file"]);
    });

    it("on conflict 의 do update 는 표로 읽지 않는다", () =>
    {
        const upsert = "insert into agent.skill (id) values (1)\n  on conflict (id) do update set id = excluded.id;";

        assert.deepEqual(seedTargets({ before: upsert, after: upsert, removed: lines(2), added: lines(2) }).tables, ["agent.skill"]);
    });

    it("do 블록 안에서 쓰는 표도 읽는다", () =>
    {
        const block = "do $$\nbegin\n  update legal.task set status = 'done';\nend\n$$;";

        assert.deepEqual(seedTargets({ before: block, after: block, removed: lines(3), added: lines(3) }).tables, ["legal.task"]);
    });

    it("임시 표를 고치면 그 임시 표를 읽어 쓰는 문의 표까지 따라간다", () =>
    {
        const staged = [
            "create temp table fk_task as select 1 as id;",
            "update fk_task set id = 2;",
            "insert into legal.task (id) select id from fk_task;",
            "insert into ops.activity (id) values (1);",
        ].join("\n");

        assert.deepEqual(seedTargets({ before: staged, after: staged, removed: lines(2), added: lines(2) }).tables, ["legal.task"]);
    });

    it("임시 함수를 고치면 그 함수를 호출하는 문의 표까지 따라간다", () =>
    {
        const helper = [
            "create function pg_temp.fk_n(seed text) returns int language sql as $$ select 1 $$;",
            "insert into org.account (id) select pg_temp.fk_n('a');",
            "insert into ops.activity (id) values (1);",
        ].join("\n");

        assert.deepEqual(seedTargets({ before: helper, after: helper, removed: lines(1), added: lines(1) }).tables, ["org.account"]);
    });

    it("임시 표를 읽기만 하는 문을 고치면 그 문의 표만 센다", () =>
    {
        const staged = [
            "create temp table fk_name (i int);",
            "insert into fk_name values (1);",
            "insert into org.account (id) select i from fk_name;",
            "insert into corp.company (id) select i from fk_name;",
        ].join("\n");

        assert.deepEqual(seedTargets({ before: staged, after: staged, removed: lines(3), added: lines(3) }).tables, ["org.account"]);
    });

    it("스키마를 적지 않은 표는 public 의 표로 읽는다", () =>
    {
        const plain = "insert into tasks (id) values (1);";

        assert.deepEqual(seedTargets({ before: plain, after: plain, removed: lines(1), added: lines(1) }).tables, ["public.tasks"]);
    });

    it("따옴표로 감싼 표 이름은 따옴표를 벗겨 읽는다", () =>
    {
        const quoted = "insert into legal.\"grant\" (id) values (1);";

        assert.deepEqual(seedTargets({ before: quoted, after: quoted, removed: lines(1), added: lines(1) }).tables, ["legal.grant"]);
    });

    it("진짜 표를 삭제하는 문을 고치면 닿는 표를 알 수 없다고 돌려준다", () =>
    {
        const drop = "drop table if exists crm.deal_line;";

        assert.ok(seedTargets({ before: drop, after: drop, removed: lines(1), added: lines(1) }).unknown !== undefined);
    });

    it("정규식의 특수 문자가 든 임시 이름도 그 이름을 호출하는 문만 따라간다", () =>
    {
        const staged = [
            "create temp table fk_$x (i int);",
            "insert into fk_$x values (1);",
            "insert into org.account (id) select i from fk_$x;",
            "insert into corp.company (id) select i from fk_y;",
        ].join("\n");

        assert.deepEqual(seedTargets({ before: staged, after: staged, removed: lines(2), added: lines(2) }).tables, ["org.account"]);
    });

    it("표를 쓰지 않는 문을 고치면 닿는 표를 알 수 없다고 돌려준다", () =>
    {
        const call = "select agent.publish_definition('deal-start');";
        const result = seedTargets({ before: call, after: call, removed: lines(1), added: lines(1) });

        assert.equal(result.tables, undefined);
        assert.match(result.unknown, /agent\.publish_definition/);
    });

    it("임시 표를 삭제하거나 트랜잭션을 여닫는 문은 표 없이 지나간다", () =>
    {
        const glue = "begin;\ndrop table if exists fk_task;\nset local search_path = public;\ncommit;\ncreate temp table fk_task (i int);";

        assert.deepEqual(seedTargets({ before: glue, after: glue, removed: lines(1, 2, 3, 4), added: lines(1, 2, 3, 4) }).tables, []);
    });
});
