/**
 * 로컬 스택 안의 리허설 DB. 시드 DB(`postgres`)와 다른 데이터베이스를 세우고, 바탕을 깔고, 가린 행을 붓고, 마이그레이션을
 * 파일마다 붓는다. psql 은 DB 컨테이너 안의 것을 써서 호스트의 버전과 무관하다
 */

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import config from "../pr-check.config.mjs";
import { REHEARSAL_DB } from "./plan.mjs";
import { DRIFT_EXCLUDED, OBJECTS_SQL } from "./snapshot.mjs";
import { cacheDir, qualified, quoteIdent, repoRoot, sh } from "./shell.mjs";
import { guardRoleCreation, parseFailure, redactValues, statementAt } from "./sql.mjs";

/** 로컬 스택의 DB 컨테이너 이름. `supabase/config.toml` 의 project_id 에서 나온다 */
export const dbContainer = () =>
{
    const config = readFileSync(join(repoRoot, "supabase/config.toml"), "utf8");

    return `supabase_db_${config.match(/^project_id\s*=\s*"([^"]+)"/m)[1]}`;
};

/** 컨테이너 안의 psql. 서버와 같은 버전이라 호스트에 psql 이 없거나 버전이 달라도 된다 */
export const psql = (container, args, options = {}) => sh("docker", ["exec", "-i", "-e", "PGPASSWORD=postgres", container, "psql", "-X", ...args], options);

export const adminArgs = (db) => ["-U", "supabase_admin", "-h", "127.0.0.1", "-d", db, "-v", "ON_ERROR_STOP=1", "-q"];
export const ownerArgs = (db) => ["-U", "postgres", "-h", "127.0.0.1", "-d", db, "-v", "ON_ERROR_STOP=1", "-q"];

/**
 * 리허설 DB 를 새로 세우고 Supabase 의 바탕을 깐다. auth · storage · realtime 은 시드 DB 에서 모양만 가져오는데, 정책(POLICY)은
 * 우리 마이그레이션이 만드는 것이라 빼고 마이그레이션이 다시 만들게 한다
 */
export const createBase = (container) =>
{
    const reset = psql(container, [...adminArgs("postgres"), "-c", `drop database if exists ${REHEARSAL_DB} with (force)`, "-c", `create database ${REHEARSAL_DB} owner postgres`]);

    if (!reset.ok)
    {
        throw new Error(`리허설 DB 를 세우지 못함: ${reset.output}`);
    }

    const dump = sh("docker", ["exec", container, "sh", "-c", [
        "pg_dump -U supabase_admin -d postgres -Fc --schema-only -n auth -n storage -n realtime -n supabase_functions -n graphql_public -f /tmp/rehearsal-boot.dump",
        "pg_restore -l /tmp/rehearsal-boot.dump | grep -v ' POLICY ' > /tmp/rehearsal-boot.list",
    ].join(" && ")]);

    if (!dump.ok)
    {
        throw new Error(`시드 DB 의 바탕을 덤프하지 못함: ${dump.output}`);
    }

    const extensions = psql(container, adminArgs(REHEARSAL_DB), { input: [
        "create schema if not exists extensions;",
        "grant usage on schema extensions to postgres, anon, authenticated, service_role;",
        "create extension if not exists \"uuid-ossp\" schema extensions;",
        "create extension if not exists pgcrypto schema extensions;",
        "create extension if not exists pg_stat_statements schema extensions;",
        "create extension if not exists supabase_vault;",
        "create extension if not exists pg_graphql;",
    ].join("\n") });

    if (!extensions.ok)
    {
        throw new Error(`리허설 DB 에 확장을 깔지 못함: ${extensions.output}`);
    }

    const restore = sh("docker", ["exec", container, "pg_restore", "-U", "supabase_admin", "-d", REHEARSAL_DB, "-L", "/tmp/rehearsal-boot.list", "/tmp/rehearsal-boot.dump"]);

    if (!restore.ok && /ERROR/.test(restore.output))
    {
        throw new Error(`리허설 DB 에 바탕을 깔지 못함: ${restore.output.slice(0, 2000)}`);
    }
};

/** 마이그레이션 파일을 역할 가드를 씌워 컨테이너의 임시 폴더로 옮긴다 */
export const stageMigrations = (container, files) =>
{
    const local = mkdtempSync(join(tmpdir(), "rehearsal-mig-"));

    for (const file of files)
    {
        writeFileSync(join(local, file), guardRoleCreation(readFileSync(join(repoRoot, "supabase/migrations", file), "utf8")));
    }

    sh("docker", ["exec", container, "rm", "-rf", "/tmp/rehearsal-mig"]);
    const copied = sh("docker", ["cp", local, `${container}:/tmp/rehearsal-mig`]);
    rmSync(local, { recursive: true, force: true });

    if (!copied.ok)
    {
        throw new Error(`마이그레이션을 컨테이너로 옮기지 못함: ${copied.output}`);
    }
};

/** 원격의 DB 에 있는 마이그레이션을 한 세션으로 차례로 붓는다. 원격이 이미 지난 길이라 막히면 바탕이 어긋난 것이다 */
export const replayLedger = (container, files) =>
{
    const script = ["\\set ON_ERROR_STOP 1", ...files.map((file) => `\\i /tmp/rehearsal-mig/${file}`)].join("\n");
    const replay = psql(container, ownerArgs(REHEARSAL_DB), { input: script, timeout: 20 * 60 * 1000 });
    const failure = parseFailure(replay.output);

    if (!replay.ok || failure !== null)
    {
        throw new Error(`원격이 이미 지난 마이그레이션을 리허설 바탕에 붓지 못함(${failure?.file ?? "?"}:${failure?.line ?? "?"} ${failure?.message ?? replay.output.slice(-500)})`);
    }
};

export const localObjects = (container) =>
{
    const result = psql(container, [...ownerArgs(REHEARSAL_DB), "-At", "-c",
        `select coalesce(json_agg(o), '[]') from (${OBJECTS_SQL(DRIFT_EXCLUDED)}) o`]);

    // 비어 오면 원격의 모든 것이 drift 로 잡히므로 실패를 그대로 올린다
    if (!result.ok || result.stdout.trim() === "")
    {
        throw new Error(`리허설 바탕의 목록을 읽지 못함: ${result.output.slice(0, 300)}`);
    }

    return JSON.parse(result.stdout.trim());
};

/**
 * drift 를 모양만 세운다. 표는 칸만, 타입 · 뷰 · 함수는 원격의 정의 그대로다. 함수가 아직 없는 표를 읽거나 뷰가 함수를 호출하면
 * 첫 턴에 실패하므로, 실패한 것을 더 세워지는 것이 없을 때까지 다시 실행한다. 끝까지 세우지 못한 것은 목록으로 돌려준다
 */
export const buildDrift = (container, objects) =>
{
    const ddl = (object) =>
    {
        if (object.kind === "schema")
        {
            return `create schema if not exists ${quoteIdent(object.name)};`;
        }

        if (object.kind === "table")
        {
            return `create table ${qualified(object.schema, object.name)} (${object.definition ?? ""});`;
        }

        if (object.kind === "view")
        {
            return `create view ${qualified(object.schema, object.name)} as ${object.definition}`;
        }

        return object.kind === "type" ? object.definition : `${object.definition};`;
    };

    let waiting = objects;
    let failed = [];

    for (let round = 0; round < 6 && waiting.length > 0; round += 1)
    {
        failed = [];

        for (const object of waiting)
        {
            // 이관 스크립트의 함수는 자기 스키마의 표와 타입을 스키마 없이 호출한다. 그 스키마를 search_path 앞에 둔다
            const path = `set search_path = ${quoteIdent(object.schema)}, public, extensions;`;
            const created = psql(container, [...ownerArgs(REHEARSAL_DB), "-c", path, "-c", ddl(object)]);

            if (!created.ok)
            {
                failed.push({ object, message: parseFailure(created.output)?.message ?? created.output.trim().slice(0, 200) });
            }
        }

        if (failed.length === waiting.length)
        {
            break;
        }

        waiting = failed.map((entry) => entry.object);
    }

    return failed.map(({ object, message }) => `${object.kind} ${object.schema}.${object.name}: ${message}`);
};

const pgClient = async () =>
{
    const require = createRequire(join(repoRoot, config.stack?.pgFrom ?? "packages/adapters-postgres", "package.json"));
    const { Client } = require("pg");
    const client = new Client({ connectionString: `postgresql://supabase_admin:postgres@127.0.0.1:${config.stack?.ports?.[0] ?? 54402}/${REHEARSAL_DB}` });
    await client.connect();

    return client;
};

/**
 * 가린 행을 붓는다. 외래 키와 트리거는 끄고(`session_replication_role = replica`) 마이그레이션이 이미 넣은 행과 겹치면 건너뛴다.
 * 표 하나가 통째로 막히면 행마다 다시 넣어 들어가지 못한 행만 센다. 끝나면 시퀀스를 표의 최댓값에 맞춘다
 */
export const loadData = async () =>
{
    const dir = join(cacheDir(), "data");
    const client = await pgClient();
    const rejected = [];
    let loaded = 0;

    try
    {
        // 표가 막혔을 때 그 표만 되돌리려고 저장점을 쓰므로 한 트랜잭션 안에서 붓는다
        await client.query("begin");
        await client.query("set local session_replication_role = replica");

        for (const file of readdirSync(dir).filter((name) => name.endsWith(".json")).sort())
        {
            const [schema, table] = file.replace(/\.json$/, "").split(".");
            const rows = JSON.parse(readFileSync(join(dir, file), "utf8"));
            const { rows: columns } = await client.query(`
                select a.attname as name, a.attidentity as identity
                  from pg_attribute a where a.attrelid = to_regclass($1) and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
                 order by a.attnum`, [qualified(schema, table)]);

            if (columns.length === 0)
            {
                rejected.push(`${schema}.${table}: 리허설 바탕에 표가 없음(${rows.length}행)`);
                continue;
            }

            const list = columns.map((column) => quoteIdent(column.name)).join(", ");
            const overriding = columns.some((column) => column.identity === "a") ? "overriding system value" : "";
            const insert = `insert into ${qualified(schema, table)} (${list}) ${overriding}
                select ${list} from jsonb_populate_recordset(null::${qualified(schema, table)}, $1::jsonb) on conflict do nothing`;

            try
            {
                await client.query("savepoint batch");
                const result = await client.query(insert, [JSON.stringify(rows)]);
                await client.query("release savepoint batch");
                loaded += result.rowCount;
            }
            catch
            {
                await client.query("rollback to savepoint batch");
                let refused = 0;
                let reason = "";

                for (const row of rows)
                {
                    try
                    {
                        await client.query("savepoint one");
                        const result = await client.query(insert, [JSON.stringify([row])]);
                        await client.query("release savepoint one");
                        loaded += result.rowCount;
                    }
                    catch (error)
                    {
                        await client.query("rollback to savepoint one");
                        refused += 1;
                        reason = reason || redactValues(error.message);
                    }
                }

                rejected.push(`${schema}.${table}: ${refused}/${rows.length}행이 들어가지 못함(${reason})`);
            }
        }

        await client.query(`
            do $sync$
            declare target record;
            begin
                for target in
                    select s.oid::regclass as seq, quote_ident(n.nspname) || '.' || quote_ident(c.relname) as tbl, quote_ident(a.attname) as col
                      from pg_class s
                      join pg_depend d on d.objid = s.oid and d.deptype in ('a', 'i')
                      join pg_class c on c.oid = d.refobjid join pg_namespace n on n.oid = c.relnamespace
                      join pg_attribute a on a.attrelid = c.oid and a.attnum = d.refobjsubid
                     where s.relkind = 'S'
                loop
                    execute format('select setval(%L, greatest(coalesce((select max(%s)::bigint from %s), 0), 1))', target.seq, target.col, target.tbl);
                end loop;
            end $sync$`);
        await client.query("commit");
    }
    finally
    {
        await client.end();
    }

    return { loaded, rejected };
};

/** 파일 하나를 한 트랜잭션으로 붓는다. 막히면 파일 · 줄 · SQL 문 · 원인을 돌려준다 */
export const applyOne = (container, file) =>
{
    const applied = psql(container, [...ownerArgs(REHEARSAL_DB), "--single-transaction", "-f", `/tmp/rehearsal-mig/${file}`], { timeout: 10 * 60 * 1000 });
    const failure = parseFailure(applied.output);

    if (applied.ok && failure === null)
    {
        return null;
    }

    const source = readFileSync(join(repoRoot, "supabase/migrations", file), "utf8");
    const statement = failure?.line ? statementAt(source, failure.line) : null;

    return { file, line: failure?.line ?? null, message: redactValues(failure?.message ?? applied.output.trim().slice(-500)),
        detail: redactValues(failure?.detail ?? null), hint: failure?.hint ?? null, statement: statement?.text ?? null };
};

/** 직전 코드에서 낱말을 찾는다. 마이그레이션과 SQL 과 문서는 뺀다. 테스트도 그 칸을 읽으면 직전 코드의 일부로 센다 */
export const gitSearch = (base) => (word) =>
{
    const grep = sh("git", ["grep", "-l", "-w", "-I", word, base, "--", "apps", "packages", ":!**/*.md", ":!supabase/**", ":!**/*.sql"]);

    return grep.stdout.split("\n").filter(Boolean).map((line) =>
    {
        const file = line.slice(base.length + 1);
        const content = sh("git", ["show", `${base}:${file}`]).stdout;

        return { file, content };
    });
};
