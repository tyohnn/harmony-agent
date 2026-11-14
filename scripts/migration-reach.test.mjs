import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { migrationReaders, migrationTargets } from "./migration-reach.mjs";

describe("migrationTargets", () =>
{
    it("칸을 더하고 인덱스를 거는 마이그레이션은 그 표 하나에 닿는다", () =>
    {
        const text = [
            "-- 메모에 고정 여부",
            "alter table notes.note add column pinned boolean not null default false;",
            "create index note_pinned_idx on notes.note (tenant_id) where pinned;",
            "comment on column notes.note.pinned is '고정한 쪽지';",
        ].join("\n");

        assert.deepEqual(migrationTargets(text), { tables: ["notes.note"], grantees: [] });
    });

    it("새 표와 그 표의 권한은 표와 받는 롤을 함께 센다", () =>
    {
        const text = [
            "create table billing.coupon (id bigint primary key, code text not null);",
            "alter table billing.coupon enable row level security;",
            "create policy deny_all on billing.coupon for all using (false);",
            "grant select (id, code), insert on billing.coupon to web_app;",
        ].join("\n");

        assert.deepEqual(migrationTargets(text), { tables: ["billing.coupon"], grantees: ["web_app"] });
    });

    it("스키마 이름이 없는 표는 public 의 것으로 읽는다", () =>
    {
        assert.deepEqual(migrationTargets("alter table companies add column memo text;"), { tables: ["public.companies"], grantees: [] });
    });

    it("뷰 · 정책 · 행 넣기 · 행 고치기는 그 표에 닿는다", () =>
    {
        const cases = {
            "create or replace view notes.note_summary as select id from notes.note;": "notes.note_summary",
            "create policy deny_all on notes.note for all using (false);": "notes.note",
            "alter policy deny_all on notes.note using (false);": "notes.note",
            "insert into billing.plan (id) values ('pro');": "billing.plan",
            "update billing.plan set name = 'Pro' where id = 'pro';": "billing.plan",
        };

        for (const [text, table] of Object.entries(cases))
        {
            assert.deepEqual(migrationTargets(text), { tables: [table], grantees: [] }, text);
        }
    });

    it("스키마 · 함수 · 트리거 · 표 삭제하기 · 권한 거두기 · 이름 바꾸기 · search_path 는 좁히지 못한다", () =>
    {
        for (const text of [
            "create schema dispatch;",
            "create function notes.touch() returns trigger language plpgsql as $$ begin return new; end $$;",
            "drop table notes.note;",
            "revoke select on notes.note from agent_app;",
            "alter table notes.note rename to memo;",
            "grant usage on schema notes to web_app;",
            "grant select on all tables in schema notes to web_app;",
            "create trigger note_touch before update on notes.note for each row execute function notes.touch();",
            "set search_path = notes;\nalter table note add column x int;",
            "select set_config('search_path', 'notes', false);\nalter table note add column x int;",
        ])
        {
            assert.ok(migrationTargets(text).unknown !== undefined, text);
        }
    });

    it("문 하나라도 좁히지 못하면 파일 전체를 모르는 것으로 둔다", () =>
    {
        const text = "alter table notes.note add column pinned boolean;\ncreate type notes.mood as enum ('a');";

        assert.match(migrationTargets(text).unknown, /create type/);
    });
});

describe("migrationReaders", () =>
{
    const roles = { "@os-playground/web": "web_app", "@os-playground/agent": "agent_app" };
    // DB 대신 표마다 읽을 수 있는 롤을 돌려주는 질의다
    const fakeQuery = (readable) => async (sql, params) =>
    {
        const table = params[0].replaceAll("\"", "");

        if (sql.includes("to_regclass"))
        {
            return { rows: [{ present: table in readable }] };
        }

        return { rows: (readable[table] ?? []).map((role) => ({ role })) };
    };

    it("표를 읽는 롤의 앱과 권한을 받은 롤의 앱만 실행된다", async () =>
    {
        const files = ["supabase/migrations/1_a.sql", "supabase/migrations/2_b.sql"];
        const texts = {
            [files[0]]: "alter table notes.note add column pinned boolean;",
            [files[1]]: "grant insert on billing.coupon to agent_app;",
        };
        const result = await migrationReaders({
            files,
            roles,
            query: fakeQuery({ "notes.note": ["web_app"], "billing.coupon": [] }),
            afterOf: (file) => texts[file],
        });

        assert.deepEqual([...result.get(files[0]).apps], ["@os-playground/web"]);
        assert.deepEqual([...result.get(files[1]).apps], ["@os-playground/agent"]);
    });

    it("삭제한 파일 · 로컬 DB 에 없는 표 · 로그인 스키마는 모르는 것으로 둔다", async () =>
    {
        const texts = {
            "a.sql": undefined,
            "b.sql": "alter table notes.ghost add column x int;",
            "c.sql": "alter table auth.users add column x int;",
        };
        const result = await migrationReaders({
            files: Object.keys(texts),
            roles,
            query: fakeQuery({ "auth.users": [] }),
            afterOf: (file) => texts[file],
        });

        for (const file of Object.keys(texts))
        {
            assert.ok(result.get(file).unknown !== undefined, file);
        }
    });
});
