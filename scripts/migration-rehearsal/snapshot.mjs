/**
 * 원격의 스냅샷. Management API 의 읽기 전용 SQL 창구로 표마다 행을 받아, 받는 즉시 마스킹한 뒤 저장소 밖에 둔다.
 * 원래 값은 디스크에 닿지 않고, 가린 값을 만드는 salt 는 `takeSnapshot` 안에서만 산다
 */

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { columnActions, maskRow } from "./mask.mjs";
import { REMOTE_REF, ledgerHash, STRUCTURE_ONLY_SCHEMAS, SUPABASE_DATA_TABLES, SYSTEM_SCHEMAS } from "./plan.mjs";
import { cacheDir, qualified, quoteLiteral, sh } from "./shell.mjs";

/**
 * 원격에 읽기 전용 SQL 을 보낸다. 클라우드 세션은 프록시가 인증을 붙이므로 토큰이 없어도 되고, 맥에서는
 * `SUPABASE_ACCESS_TOKEN` 이 있어야 한다. node 의 fetch 가 프록시 env 를 따르지 않아 curl 로 보낸다
 */
const remoteQuery = (query) =>
{
    const token = process.env.SUPABASE_ACCESS_TOKEN ?? "proxy-injected";
    // ⚠ 토큰을 명령줄에 넣지 않는다. 같은 호스트의 `ps` 에 보인다. 헤더는 나만 읽는 파일로 넘기고 곧 삭제한다
    const headerDir = mkdtempSync(join(tmpdir(), "rehearsal-"));
    const headerFile = join(headerDir, "headers");

    writeFileSync(headerFile, `Authorization: Bearer ${token}\nContent-Type: application/json\n`, { mode: 0o600 });

    const result = (() =>
    {
        try
        {
            return sh("curl", ["-sS", "--fail-with-body", "-X", "POST",
                `https://api.supabase.com/v1/projects/${REMOTE_REF}/database/query`,
                "-H", `@${headerFile}`, "--data-binary", "@-"],
            { input: JSON.stringify({ query, read_only: true }), timeout: 120_000 });
        }
        finally
        {
            rmSync(headerDir, { recursive: true, force: true });
        }
    })();

    if (!result.ok)
    {
        throw new Error(`원격에 물어보지 못했습니다(${result.output.slice(0, 300)}). 맥에서 실행한다면 SUPABASE_ACCESS_TOKEN 을 내보냅니다`);
    }

    return JSON.parse(result.stdout);
};

const CATALOG_SCHEMAS_SQL = (list) => [...list].map(quoteLiteral).join(", ");

/** 원격의 DB */
export const remoteLedger = () => remoteQuery("select version from supabase_migrations.schema_migrations order by 1").map((row) => row.version);

/** 행을 받을 표와 칸, 칸에 걸린 목록 CHECK, 문자 칸 사이의 외래 키 */
const remoteDataCatalog = () =>
{
    const excluded = CATALOG_SCHEMAS_SQL(new Set([...SYSTEM_SCHEMAS, ...STRUCTURE_ONLY_SCHEMAS]));
    const columns = remoteQuery(`
        select n.nspname as schema, c.relname as table, a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
               format_type(coalesce(nullif(bt.typbasetype, 0), a.atttypid), a.atttypmod) as base,
               coalesce(et.typtype = 'e', false) as "isEnum",
               exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'c' and k.conkey = array[a.attnum]
                       and pg_get_constraintdef(k.oid) ~* 'ANY \\(\\(?ARRAY\\[') as "enumCheck"
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
          join pg_type bt on bt.oid = a.atttypid
          left join pg_type et on et.oid = case when bt.typelem <> 0 and bt.typlen = -1 then bt.typelem else coalesce(nullif(bt.typbasetype, 0), bt.oid) end
         where c.relkind in ('r', 'p') and n.nspname not in (${excluded}) and n.nspname not like 'pg\\_%'
           and (n.nspname not in ('auth', 'storage') or n.nspname || '.' || c.relname in (${CATALOG_SCHEMAS_SQL(SUPABASE_DATA_TABLES)}))
         order by 1, 2, a.attnum`);
    const foreignKeys = remoteQuery(`
        select cn.nspname || '.' || cc.relname || '.' || ca.attname as child, pn.nspname || '.' || pc.relname || '.' || pa.attname as parent
          from pg_constraint k
          join lateral unnest(k.conkey, k.confkey) as u(c, p) on true
          join pg_class cc on cc.oid = k.conrelid join pg_namespace cn on cn.oid = cc.relnamespace
          join pg_attribute ca on ca.attrelid = k.conrelid and ca.attnum = u.c
          join pg_class pc on pc.oid = k.confrelid join pg_namespace pn on pn.oid = pc.relnamespace
          join pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = u.p
         where k.contype = 'f'`);

    return { columns, foreignKeys };
};

/** 원격의 표 · 뷰 · 함수 · 스키마 목록. drift 를 세우는 데 쓰는 정의(뷰 본문 · 표의 칸 · 함수 정의)를 함께 받는다 */
export const OBJECTS_SQL = (excluded) => `
    select 'schema' as kind, n.nspname as schema, n.nspname as name, null::text as args, null::text as definition, null::text[] as reads
      from pg_namespace n where n.nspname not in (${excluded}) and n.nspname not like 'pg\\_%'
    union all
    select case when c.relkind in ('v', 'm') then 'view' else 'table' end, n.nspname, c.relname, null,
           case when c.relkind in ('v', 'm') then pg_get_viewdef(c.oid)
                else (select string_agg(quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum)
                        from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) end,
           case when c.relkind in ('v', 'm') then
                (select array_agg(distinct rn.nspname || '.' || rc.relname)
                   from pg_rewrite r join pg_depend d on d.objid = r.oid and d.classid = 'pg_rewrite'::regclass
                   join pg_class rc on rc.oid = d.refobjid join pg_namespace rn on rn.oid = rc.relnamespace
                  where r.ev_class = c.oid and rc.oid <> c.oid) end
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p', 'v', 'm') and n.nspname not in (${excluded}) and n.nspname not like 'pg\\_%'
       and not exists (select 1 from pg_depend e where e.objid = c.oid and e.deptype = 'e')
    union all
    select 'type', n.nspname, t.typname, null,
           case t.typtype
                when 'e' then format('create type %I.%I as enum (%s);', n.nspname, t.typname,
                    (select string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid))
                else format('create domain %I.%I as %s %s;', n.nspname, t.typname, format_type(t.typbasetype, t.typtypmod),
                    coalesce((select string_agg(pg_get_constraintdef(k.oid), ' ') from pg_constraint k where k.contypid = t.oid), '')) end,
           null
      from pg_type t join pg_namespace n on n.oid = t.typnamespace
     where t.typtype in ('e', 'd') and n.nspname not in (${excluded}) and n.nspname not like 'pg\\_%'
       and not exists (select 1 from pg_depend e where e.objid = t.oid and e.deptype = 'e')
    union all
    select 'function', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid), pg_get_functiondef(p.oid), null
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.prokind in ('f', 'p') and n.nspname not in (${excluded}) and n.nspname not like 'pg\\_%'
       and not exists (select 1 from pg_depend e where e.objid = p.oid and e.deptype = 'e')`;

/** auth · storage 의 Supabase 표는 drift 에서 뺀다. 버전이 로컬과 호스팅에서 다를 뿐 우리가 만든 것이 아니다 */
export const DRIFT_EXCLUDED = CATALOG_SCHEMAS_SQL(new Set([...SYSTEM_SCHEMAS, "auth", "storage"]));

const PAGE_ROWS = 1000;

/** 표마다 행 수. 작은 표를 한 쿼리로 묶어 받으려고 먼저 센다 */
const remoteCounts = (tables) =>
    Object.fromEntries(remoteQuery(tables.map((name) =>
    {
        const [schema, table] = name.split(".");

        return `select ${quoteLiteral(name)} as name, count(*)::int as rows from ${qualified(schema, table)}`;
    }).join(" union all ")).map((row) => [row.name, row.rows]));

/**
 * 작은 표 여럿을 한 쿼리로 받는다. Management API 한 번이 1~3초라 표마다 따로 물으면 표 200개에 10분이 넘는다.
 * 돌려주는 것은 표 이름에서 행 목록으로 가는 객체다
 */
const fetchTables = (names) =>
    remoteQuery(`select json_build_object(${names.map((name) =>
    {
        const [schema, table] = name.split(".");

        return `${quoteLiteral(name)}, (select coalesce(json_agg(to_jsonb(t)), '[]'::json) from ${qualified(schema, table)} t)`;
    }).join(", ")}) as rows`)[0].rows;

const fetchTable = (schema, table, onRows) =>
{
    const page = PAGE_ROWS;

    for (let offset = 0; ; offset += page)
    {
        const rows = remoteQuery(`select coalesce(json_agg(r), '[]'::json) as rows
            from (select to_jsonb(t) as r from ${qualified(schema, table)} t order by ctid limit ${page} offset ${offset}) s`)[0].rows;
        onRows(rows);

        if (rows.length < page)
        {
            return;
        }
    }
};

/**
 * 스냅샷을 받는다. 칸마다의 처리를 먼저 정하고, 행을 받는 대로 마스킹한 뒤에 디스크에 쓴다. salt 는 이 함수 안에서만 산다
 */
export const takeSnapshot = (ledger, log) =>
{
    const dir = cacheDir();
    const salt = randomBytes(32).toString("hex");
    const { columns, foreignKeys } = remoteDataCatalog();
    const columnMap = new Map(columns.map((column) => [`${column.schema}.${column.table}.${column.name}`, column]));
    const actions = columnActions(columnMap, foreignKeys);
    const tables = [...new Set(columns.map((column) => `${column.schema}.${column.table}`))];

    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "data"), { recursive: true, mode: 0o700 });

    const counts = {};
    const store = (name, rows) =>
    {
        const tableActions = new Map([...actions].filter(([key]) => key.startsWith(`${name}.`)).map(([key, value]) => [key.slice(name.length + 1), value]));
        const masked = rows.map((row) => maskRow(row, tableActions, salt));

        counts[name] = masked.length;

        if (masked.length > 0)
        {
            writeFileSync(join(dir, "data", `${name}.json`), JSON.stringify(masked), { mode: 0o600 });
        }
    };

    const sizes = remoteCounts(tables);
    let batch = [];
    let batchRows = 0;
    const flush = () =>
    {
        if (batch.length > 0)
        {
            const fetched = fetchTables(batch);
            batch.forEach((name) => store(name, fetched[name] ?? []));
        }

        batch = [];
        batchRows = 0;
    };

    for (const name of tables)
    {
        const size = sizes[name] ?? 0;

        if (size > PAGE_ROWS)
        {
            const [schema, table] = name.split(".");
            const rows = [];
            fetchTable(schema, table, (page) => rows.push(...page));
            store(name, rows);
            continue;
        }

        if (batchRows + size > PAGE_ROWS || batch.length >= 40)
        {
            flush();
        }

        batch.push(name);
        batchRows += size;
    }

    flush();

    const objects = remoteQuery(OBJECTS_SQL(DRIFT_EXCLUDED));
    const meta = { takenAt: new Date().toISOString(), ref: REMOTE_REF, ledgerHash: ledgerHash(ledger), ledger, counts };

    writeFileSync(join(dir, "objects.json"), JSON.stringify(objects), { mode: 0o600 });
    writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 4), { mode: 0o600 });
    log(`스냅샷: 표 ${tables.length}개 · 행 ${Object.values(counts).reduce((sum, count) => sum + count, 0)}개를 가려 받음`);

    return meta;
};

export const readMeta = () =>
{
    const path = join(cacheDir(), "meta.json");

    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
};
