import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    columnAction,
    columnActions,
    destructiveChanges,
    driftObjects,
    guardRoleCreation,
    ledgerHash,
    maskJson,
    maskRow,
    maskString,
    parseFailure,
    pendingMigrations,
    readersOf,
    redactValues,
    snapshotFresh,
    statementAt,
    STRUCTURE_ONLY_SCHEMAS,
} from "./migration-rehearsal.mjs";
import config from "./pr-check.config.mjs";

const SALT = "test-salt";

describe("pendingMigrations", () =>
{
    const files = ["20261030000002_b.sql", "20261028000001_a.sql", "20261029000001_c.sql", "README.md"];

    it("원격의 DB 에 없는 파일만 선택한다", () =>
    {
        const plan = pendingMigrations(files, ["20261028000001"]);

        assert.deepEqual(plan.pending, ["20261029000001_c.sql", "20261030000002_b.sql"]);
        assert.deepEqual(plan.replay, ["20261028000001_a.sql"]);
    });

    it("버전 번호 순으로 늘어놓는다", () =>
    {
        const plan = pendingMigrations(files, []);

        assert.deepEqual(plan.pending, ["20261028000001_a.sql", "20261029000001_c.sql", "20261030000002_b.sql"]);
    });

    it("원격에만 있는 버전은 「저장소에 없는 버전」으로 따로 알린다", () =>
    {
        const plan = pendingMigrations(files, ["20261028000001", "20261001000000"]);

        assert.deepEqual(plan.missingInRepo, ["20261001000000"]);
    });
});

describe("guardRoleCreation", () =>
{
    it("줄 첫머리의 create role 만 「없으면 만든다」로 감싸고 줄 수를 지킨다", () =>
    {
        const sql = "create role document_room nologin\n    noinherit;\ndo $$ begin\n    create role inner_role;\nend $$;\n";
        const guarded = guardRoleCreation(sql);

        assert.match(guarded, /if not exists \(select from pg_roles where rolname = 'document_room'\)/);
        assert.match(guarded, /^ {4}create role inner_role;$/m);
        assert.equal(guarded.split("\n").length, sql.split("\n").length);
    });

    it("따옴표 없는 이름은 소문자로 대조한다", () =>
    {
        assert.match(guardRoleCreation("create role Cmo_Storage;"), /rolname = 'cmo_storage'/);
    });
});

describe("maskString", () =>
{
    it("같은 값은 항상 같은 마스킹 값이 된다", () =>
    {
        assert.equal(maskString("kim@example.com", SALT), maskString("kim@example.com", SALT));
        assert.notEqual(maskString("kim@example.com", SALT), maskString("lee@example.com", SALT));
    });

    it("길이와 숫자 · 영문 · 한글 · 기호의 위치를 그대로 둔다", () =>
    {
        const phone = maskString("010-1234-5678", SALT);
        const email = maskString("Kim.J@withresolv.ai", SALT);
        const name = maskString("홍길동 (대표)", SALT);

        assert.match(phone, /^\d{3}-\d{4}-\d{4}$/);
        assert.match(email, /^[A-Z][a-z]{2}\.[A-Z]@[a-z]{10}\.[a-z]{2}$/);
        assert.match(name, /^[가-힣]{3} \([가-힣]{2}\)$/);
    });

    it("가린 값에 원래 값의 글자가 남지 않는다", () =>
    {
        const original = "1234567890가나다라abcXYZ";
        const masked = maskString(original, SALT);

        for (const [index, char] of Array.from(original).entries())
        {
            assert.notEqual(Array.from(masked)[index], char);
        }
    });

    it("날짜 · 연월 · 시각 꼴은 그대로 둔다", () =>
    {
        for (const value of ["2026-09", "2026-09-30", "2026-09-30T01:02:03.456+09:00"])
        {
            assert.equal(maskString(value, SALT), value);
        }
    });

    it("null 과 빈 문자열은 그대로 둔다", () =>
    {
        assert.equal(maskString(null, SALT), null);
        assert.equal(maskString("", SALT), "");
    });
});

describe("columnAction", () =>
{
    const column = (name, type, enumCheck = false) => ({ name, type, enumCheck });

    it("문자 칸은 기본으로 가린다", () =>
    {
        assert.equal(columnAction(column("email", "text")), "mask");
        assert.equal(columnAction(column("name", "character varying(100)")), "mask");
        assert.equal(columnAction(column("tags", "text[]")), "mask");
    });

    it("status · kind · role 같은 코드 칸은 가리지 않는다", () =>
    {
        assert.equal(columnAction(column("status", "text")), "keep");
        assert.equal(columnAction(column("kind", "text")), "keep");
        assert.equal(columnAction(column("member_role", "text")), "keep");
        assert.equal(columnAction(column("service_codes", "text[]")), "keep");
    });

    it("값을 목록으로 묶는 CHECK 가 걸린 문자 칸은 가리지 않는다", () =>
    {
        assert.equal(columnAction(column("tone", "text", true)), "keep");
    });

    it("모르는 타입은 문자열로 보고 가리고, 도메인은 바탕 타입으로 본다", () =>
    {
        assert.equal(columnAction(column("payload", "hstore")), "mask");
        assert.equal(columnAction(column("search", "tsvector")), "blank");
        assert.equal(columnAction({ name: "email", type: "public.email_address", base: "text" }), "mask");
        assert.equal(columnAction({ name: "tone", type: "legal.tone", isEnum: true }), "keep");
    });

    it("칸 목록에 없는 칸(생성 칸)은 행에서 버린다", () =>
    {
        const actions = new Map([["title", { action: "mask", type: "text" }]]);

        assert.deepEqual(Object.keys(maskRow({ title: "홍길동 자문", search: "'홍길동':1" }, actions, SALT)), ["title"]);
    });

    it("숫자 · 날짜 · 호출되언 · uuid 칸은 가리지 않는다", () =>
    {
        for (const type of ["integer", "numeric(12,2)", "timestamp with time zone", "date", "boolean", "uuid", "bigint"])
        {
            assert.equal(columnAction(column("anything", type)), "keep");
        }
    });

    it("jsonb 는 안의 문자열을 가리고 키와 코드 칸 이름의 값은 남긴다", () =>
    {
        assert.equal(columnAction(column("payload", "jsonb")), "json");

        const masked = maskJson({ status: "done", contact: { name: "홍길동", phones: ["010-1111-2222"] }, count: 3 }, SALT);

        assert.equal(masked.status, "done");
        assert.equal(masked.count, 3);
        assert.deepEqual(Object.keys(masked.contact), ["name", "phones"]);
        assert.notEqual(masked.contact.name, "홍길동");
        assert.match(masked.contact.phones[0], /^\d{3}-\d{4}-\d{4}$/);
    });

    it("외래 키로 잇는 문자 칸은 부모 칸의 처리를 따른다", () =>
    {
        const columns = new Map([
            ["ops.catalog.code", column("code", "text", true)],
            ["crm.deal.catalog_ref", column("catalog_ref", "text")],
        ]);
        const actions = columnActions(columns, [{ child: "crm.deal.catalog_ref", parent: "ops.catalog.code" }]);

        assert.equal(actions.get("crm.deal.catalog_ref").action, "keep");
    });

    it("설정의 structureOnlySchemas 에 적은 스키마만 행을 받지 않고 모양만 가져온다", () =>
    {
        assert.deepEqual([...STRUCTURE_ONLY_SCHEMAS].sort(), [...(config.rehearsal?.structureOnlySchemas ?? [])].sort());
    });
});

describe("driftObjects", () =>
{
    const table = (schema, name) => ({ kind: "table", schema, name });
    const view = (schema, name, reads) => ({ kind: "view", schema, name, reads });

    it("원격에는 있고 마이그레이션을 다시 부은 DB 에는 없는 표와 뷰를 선택한다", () =>
    {
        const remote = [table("billing", "hour_entry"), { kind: "schema", schema: "migration", name: "migration" }, table("migration", "id_map"), view("migration", "legacy_hour_source_key", ["billing.hour_entry"])];
        const local = [table("billing", "hour_entry"), table("billing", "gone")];
        const drift = driftObjects(remote, local);

        assert.deepEqual(drift.missing.map((object) => `${object.kind}:${object.schema}.${object.name}`),
            ["schema:migration.migration", "table:migration.id_map", "view:migration.legacy_hour_source_key"]);
        assert.deepEqual(drift.extra.map((object) => object.name), ["gone"]);
    });

    it("뷰가 다른 뷰를 읽으면 읽히는 뷰를 먼저 세운다", () =>
    {
        const remote = [view("migration", "outer", ["migration.inner"]), view("migration", "inner", ["billing.hour_entry"])];
        const drift = driftObjects(remote, []);

        assert.deepEqual(drift.missing.map((object) => object.name), ["inner", "outer"]);
    });
});

describe("parseFailure", () =>
{
    const output = [
        "psql:/tmp/rehearsal-mig/20261028095744_drop_partner_bonus_referral.sql:31: ERROR:  cannot drop column source of table billing.hour_entry because other objects depend on it",
        "DETAIL:  view migration.legacy_hour_source_key depends on column source of table billing.hour_entry",
        "HINT:  Use DROP ... CASCADE to drop the dependent objects too.",
    ].join("\n");

    it("psql 의 오류에서 파일 · 줄 · 원인 · DETAIL · HINT 를 읽는다", () =>
    {
        assert.deepEqual(parseFailure(output), {
            file: "20261028095744_drop_partner_bonus_referral.sql",
            line: 31,
            message: "cannot drop column source of table billing.hour_entry because other objects depend on it",
            detail: "view migration.legacy_hour_source_key depends on column source of table billing.hour_entry",
            hint: "Use DROP ... CASCADE to drop the dependent objects too.",
        });
        assert.equal(parseFailure("ALTER TABLE\n"), null);
    });

    it("보고에 행의 값이 남지 않게 삭제한다", () =>
    {
        assert.equal(redactValues("Failing row contains (12, 홍길동, 010-1234-5678)."), "Failing row contains (…).");
        assert.equal(redactValues("Key (email)=(kim@example.com) already exists."), "Key (email)=(…) already exists.");
        assert.equal(redactValues("invalid input syntax for type uuid: \"홍길동\""), "invalid input syntax for type uuid: \"…\"");
    });

    it("그 줄을 품은 SQL 문 한 개를 찾아 보인다", () =>
    {
        const sql = "-- 헤더 주석; 세미콜론\ndelete from a\n where b = 'x;y';\n\nalter table c\n    drop column d;\n";

        assert.equal(statementAt(sql, 6).text, "alter table c\n    drop column d");
        assert.equal(statementAt(sql, 3).text, "delete from a\n where b = 'x;y'");
    });
});

describe("snapshotFresh", () =>
{
    const now = Date.parse("2026-10-30T12:00:00Z");
    const hash = ledgerHash(["20261028000001"]);

    it("받은 지 24시간 안이면 다시 받지 않는다", () =>
    {
        assert.equal(snapshotFresh({ takenAt: "2026-10-30T01:00:00Z", ledgerHash: hash }, now, hash), true);
        assert.equal(snapshotFresh({ takenAt: "2026-10-29T11:00:00Z", ledgerHash: hash }, now, hash), false);
        assert.equal(snapshotFresh(null, now, hash), false);
    });

    it("원격의 마이그레이션 DB 가 바뀌었으면 24시간 안이어도 다시 받는다", () =>
    {
        assert.equal(snapshotFresh({ takenAt: "2026-10-30T11:00:00Z", ledgerHash: hash }, now, ledgerHash(["20261028000001", "20261030000000"])), false);
    });
});

describe("destructiveChanges", () =>
{
    it("drop column · rename column · drop table · set not null · 칸 타입 바꾸기를 찾아 표 · 칸 이름과 함께 돌려준다", () =>
    {
        const sql = [
            "alter table billing.hour_entry",
            "    drop constraint hour_entry_source_check,",
            "    drop column source;",
            "drop table billing.partner_link;",
            "alter table crm.deal rename column title to name;",
            "alter table crm.deal alter column name set not null, alter column amount type bigint;",
            "alter table ops.memo rename to note;",
        ].join("\n");

        assert.deepEqual(destructiveChanges(sql).map(({ kind, table, column, to }) => [kind, table, column, to].filter(Boolean).join(" ")), [
            "drop column billing.hour_entry source",
            "drop table billing.partner_link",
            "rename column crm.deal title name",
            "set not null crm.deal name",
            "alter type crm.deal amount",
            "rename table ops.memo note",
        ]);
    });

    it("뷰 · 함수 · 타입 · 스키마 삭제하기와 다른 스키마로 옮기기도 찾는다", () =>
    {
        const sql = [
            "drop view if exists migration.legacy_balance cascade;",
            "drop function legal.task_label(bigint, text);",
            "drop type crm.deal_tone;",
            "drop schema staging_import cascade;",
            "alter table ops.memo set schema archive;",
        ].join("\n");

        assert.deepEqual(destructiveChanges(sql).map(({ kind, table, to }) => [kind, table, to].filter(Boolean).join(" ")), [
            "drop view migration.legacy_balance",
            "drop function legal.task_label",
            "drop type crm.deal_tone",
            "drop schema staging_import",
            "move table ops.memo archive",
        ]);
    });

    it("주석과 문자열 안의 drop 은 세지 않는다", () =>
    {
        const sql = "-- alter table a drop column b;\ncomment on table a is 'drop table a';\nalter table a drop default;\n";

        assert.deepEqual(destructiveChanges(sql), []);
    });

    const search = (hits) => (word) => hits.filter((hit) => new RegExp(String.raw`\b${word}\b`).test(hit.content));

    it("직전 코드(base 브랜치)가 그 칸 이름을 읽던 곳이 있으면 경고에 파일을 붙인다", () =>
    {
        const hits = [
            { file: "packages/operations/src/hourEntry.ts", content: "select source from billing.hour_entry" },
            { file: "apps/admin/src/other.ts", content: "const source = 1;" },
        ];

        assert.deepEqual(readersOf({ kind: "drop column", table: "billing.hour_entry", column: "source" }, search(hits)), ["packages/operations/src/hourEntry.ts"]);
    });

    it("직전 코드가 이미 그 칸을 읽지 않으면 경고하지 않는다", () =>
    {
        assert.deepEqual(readersOf({ kind: "drop table", table: "billing.partner_link" }, search([{ file: "a.ts", content: "partner" }])), []);
    });
});
