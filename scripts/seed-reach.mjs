/**
 * 시드 파일의 변경이 어느 표에 닿고, 그 표를 어느 앱이 읽는지 찾는다. `pr:check` 의 e2e 칸이 시드만 바뀐 PR 에서 앱마다
 * 스펙을 모두 실행하지 않고 그 표를 읽는 앱만 실행하려고 쓴다. 시드 한 줄을 고친 PR 이 모든 앱의
 * e2e 를 실행하지 않게 하려는 것이다.
 *
 *   1. `seedTargets` 는 diff 가 닿은 줄을 품은 SQL 문을 찾고, 그 문이 쓰는 표를 모은다. 순수 함수라 `seed-reach.test.mjs` 가 테스트한다.
 *   2. `seedReaders` 는 그 표를 로컬 DB 에 물어 앱마다 읽을 수 있는지 본다. 앱의 롤이 모두 `bypassrls` 라 GRANT 가 유일한
 *      경계이므로, 롤이 그 표를(또는 그 표를 읽는 뷰나 SECURITY DEFINER 함수를) 읽을 수 없으면 그 앱의 화면은 그 행을 보지 못한다.
 *
 * ⚠ **모르면 모든 앱을 실행한다.** 표를 쓰지 않는 문(함수 호출 같은 것)을 고쳤거나, DB 에 없는 표거나, `auth` · `storage` 처럼
 *    앱의 롤이 직접 읽지 않아도 모든 화면에 닿는 스키마면 닿는 앱을 알 수 없다고 돌려준다.
 * ⚠ **임시 표와 임시 함수는 따라간다.** 시드는 `create temp table fk_task` 에 값을 만들고 다음 문에서 그 표를 읽어 진짜 표에
 *    붓는다. 임시 이름을 쓰거나 정의하는 문을 고치면 그 이름을 호출하는 문도 고친 것으로 센다.
 * ⚠ **트리거가 다른 표에 쓰면 그 표도 센다.** 트리거 함수의 본문에서 쓰는 표를 같은 방법으로 읽는다. 외래 키의
 *    cascade · set null · set default 로 행이 함께 바뀌는 자식 표도 센다. 행을 고치거나 삭제한 표에서만 따라간다.
 */

const NAME = String.raw`((?:"[^"]+"|[A-Za-z_][\w$]*)(?:\.(?:"[^"]+"|[A-Za-z_][\w$]*))?)`;
/**
 * 표에 쓰는 문이다. `mutates` 는 이미 있는 행을 고치거나(`updated`) 삭제하는(`deleted`) 문이다. 외래 키의 on update · on delete 규칙에
 * 따라 자식 표의 행도 함께 바뀔 수 있다
 */
const WRITES = [
    { pattern: new RegExp(String.raw`\binsert\s+into\s+${NAME}`, "gi"), mutates: null },
    // `on conflict ... do update` · `for update` · `for no key update` 의 update 는 표를 가리키지 않는다
    { pattern: new RegExp(String.raw`(?<!\b(?:do|for|key)\s+)\bupdate\s+(?:only\s+)?${NAME}`, "gi"), mutates: "updated" },
    { pattern: new RegExp(String.raw`\bdelete\s+from\s+(?:only\s+)?${NAME}`, "gi"), mutates: "deleted" },
    { pattern: new RegExp(String.raw`\btruncate\s+(?:table\s+)?(?:only\s+)?${NAME}`, "gi"), mutates: "deleted" },
    { pattern: new RegExp(String.raw`\bmerge\s+into\s+${NAME}`, "gi"), mutates: "deleted" },
    { pattern: new RegExp(String.raw`\bcopy\s+${NAME}`, "gi"), mutates: null },
    { pattern: new RegExp(String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${NAME}`, "gi"), mutates: "updated" },
];
const TEMP_TABLE = new RegExp(String.raw`\bcreate\s+(?:global\s+|local\s+)?(?:temp|temporary)\s+table\s+(?:if\s+not\s+exists\s+)?${NAME}`, "gi");
/** 임시 표나 임시 함수를 삭제하는 문만 표 없이 지나간다. 진짜 표를 삭제하는 문은 무엇에 닿는지 알 수 없다 */
const DROP = new RegExp(String.raw`^\s*drop\s+(?:table|function)\s+(?:if\s+exists\s+)?${NAME}`, "i");
const TEMP_FUNCTION = /\bcreate\s+(?:or\s+replace\s+)?function\s+pg_temp\.([A-Za-z_][\w$]*)/gi;
/** 표를 쓰지 않아도 데이터를 바꾸지 않는 문이다. `setval` 은 행이 아니라 다음 번호만 바꾼다 */
export const NEUTRAL = /^\s*(begin|commit|rollback|start\s+transaction|savepoint|release|set|reset|analyze|vacuum|select\s+(set_config|setval)\s*\()/i;
/** 본문이 코드인 달러 인용이다. 나머지 달러 인용(스킬 본문 같은 것)은 값이라 삭제한다 */
const CODE_BODY = /^\s*(do\b|create\s+(or\s+replace\s+)?(function|procedure)\b)/i;

export const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 이름이 글자 그대로 있는 위치다. `$` 가 이름에 들 수 있어 `\b` 대신 앞뒤가 이름의 글자가 아닌 것을 본다 */
const mentions = (name, code) => new RegExp(`(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`, "i").test(code);

const unquote = (part) => (part.startsWith("\"") ? part.slice(1, -1) : part.toLowerCase());
export const splitName = (name) => name.match(/"[^"]+"|[^.]+/g).map(unquote);

/**
 * SQL 을 문으로 자른다. `code` 는 주석과 문자열을 삭제한 텍스트이고 `start` · `end` 는 문의 첫 글자와 끝(`;`)이 있는 줄이다
 */
export const splitStatements = (text) =>
{
    const statements = [];
    let code = "";
    let start;
    let line = 1;
    let index = 0;

    const take = (piece) =>
    {
        if (start === undefined && /\S/.test(piece))
        {
            start = line;
        }

        code += piece;
    };

    while (index < text.length)
    {
        const char = text[index];
        const rest = text.slice(index);

        if (rest.startsWith("--"))
        {
            const end = text.indexOf("\n", index);

            index = end === -1 ? text.length : end;
            continue;
        }

        if (rest.startsWith("/*"))
        {
            const end = text.indexOf("*/", index + 2);
            const skipped = text.slice(index, end === -1 ? text.length : end + 2);

            line += skipped.split("\n").length - 1;
            index += skipped.length;
            take(" ");
            continue;
        }

        const dollar = rest.match(/^\$([A-Za-z_]\w*)?\$/);

        if (char === "'" || dollar !== null)
        {
            const close = char === "'" ? "'" : dollar[0];
            let end = text.indexOf(close, index + (char === "'" ? 1 : close.length));

            // '' 는 따옴표 하나를 적은 것이라 문자열이 이어진다
            while (char === "'" && end !== -1 && text[end + 1] === "'")
            {
                end = text.indexOf("'", end + 2);
            }

            const literal = text.slice(index, end === -1 ? text.length : end + close.length);
            const body = literal.slice(close.length, literal.length - close.length);

            // 코드 본문 안의 문자열(`do $$` 안의 `$md$ … $md$` 같은 것)도 삭제한다
            take(dollar !== null && CODE_BODY.test(code) ? ` ${splitStatements(body).map((inner) => inner.code).join(";")} ` : " '' ");
            line += literal.split("\n").length - 1;
            index += literal.length;
            continue;
        }

        if (char === ";")
        {
            if (start !== undefined)
            {
                statements.push({ start, end: line, code });
            }

            code = "";
            start = undefined;
            index += 1;
            continue;
        }

        if (char === "\n")
        {
            line += 1;
        }

        take(char);
        index += 1;
    }

    if (start !== undefined)
    {
        statements.push({ start, end: line, code });
    }

    return statements;
};

const matchesOf = (patterns, code) => patterns.flatMap((pattern) => [...code.matchAll(pattern)].map((match) => match[1]));

/** 문 하나가 쓰는 이름과 정의하는 임시 이름이다 */
const analyze = (code) => ({
    writes: WRITES.flatMap(({ pattern, mutates }) => matchesOf([pattern], code).map((name) => ({ name, mutates }))),
    defines: [...matchesOf([TEMP_TABLE], code), ...matchesOf([TEMP_FUNCTION], code)].map((name) => splitName(name).pop()),
});

/** 버전 하나(옛 파일 또는 새 파일)에서 바뀐 줄이 닿는 표다 */
const targetsIn = (text, changed) =>
{
    if (text === undefined || changed.size === 0)
    {
        return { tables: [] };
    }

    const statements = splitStatements(text);
    const locals = new Set(statements.flatMap((statement) => analyze(statement.code).defines));
    const tables = new Set();
    const mutated = { updated: new Set(), deleted: new Set() };
    const dirty = new Set();
    const seen = new Set();
    let unknown;

    const visit = (statement) =>
    {
        if (seen.has(statement))
        {
            return;
        }

        seen.add(statement);
        const { writes, defines } = analyze(statement.code);

        defines.forEach((name) => dirty.add(name));

        for (const { name, mutates } of writes)
        {
            const parts = splitName(name);

            if (parts.length === 1 && locals.has(parts[0]))
            {
                dirty.add(parts[0]);
            }
            else if (parts[0] === "pg_temp")
            {
                dirty.add(parts[1]);
            }
            else
            {
                const table = parts.length === 1 ? `public.${parts[0]}` : parts.join(".");

                tables.add(table);

                if (mutates !== null)
                {
                    mutated[mutates].add(table);
                }
            }
        }

        const dropped = DROP.exec(statement.code);
        const droppedLocal = dropped !== null && ((parts) => parts[0] === "pg_temp" || (parts.length === 1 && locals.has(parts[0])))(splitName(dropped[1]));

        if (writes.length === 0 && defines.length === 0 && !droppedLocal && !NEUTRAL.test(statement.code))
        {
            unknown ??= `표를 쓰지 않는 문을 수정함: ${statement.code.trim().replace(/\s+/g, " ").slice(0, 80)}`;
        }
    };

    for (const statement of statements)
    {
        if ([...changed].some((number) => number >= statement.start && number <= statement.end))
        {
            visit(statement);
        }
    }

    // 고친 임시 이름을 호출하는 문도 고친 것으로 센다. 그 문이 다른 임시 이름을 쓰면 그것도 따라간다
    let size = -1;

    while (dirty.size !== size)
    {
        size = dirty.size;

        for (const statement of statements)
        {
            if ([...dirty].some((name) => mentions(name, statement.code)))
            {
                visit(statement);
            }
        }
    }

    return unknown === undefined ? { tables: [...tables], updated: [...mutated.updated], deleted: [...mutated.deleted] } : { unknown };
};

/** 함수 본문 같은 텍스트 전체가 쓰는 진짜 표다. 트리거 함수는 `return new` 같은 문을 함께 가지므로 문을 가리지 않고 쓰는 표만 모은다 */
const writtenTables = (text) =>
{
    const names = splitStatements(text).flatMap((statement) => analyze(statement.code).writes).map(({ name }) => splitName(name));

    return [...new Set(names.filter((parts) => parts.length === 2 && parts[0] !== "pg_temp").map((parts) => parts.join(".")))];
};

/** `git diff -U0` 의 hunk 헤더에서 옛 파일의 삭제한 줄과 새 파일의 더한 줄 번호를 읽는다 */
export const changedLines = (diff) =>
{
    const removed = new Set();
    const added = new Set();
    const range = (from, count, into) =>
    {
        for (let number = from; number < from + count; number += 1)
        {
            into.add(number);
        }
    };

    for (const match of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm))
    {
        range(Number(match[1]), match[2] === undefined ? 1 : Number(match[2]), removed);
        range(Number(match[3]), match[4] === undefined ? 1 : Number(match[4]), added);
    }

    return { removed, added };
};

/**
 * 시드 파일 하나의 변경이 쓰는 표다. 삭제한 줄은 옛 파일(`before`)에서, 더한 줄은 새 파일(`after`)에서 찾는다.
 * `updated` · `deleted` 는 그 가운데 이미 있는 행을 고치거나 삭제하는 표다. 닿는 표를 알 수 없으면 `{ unknown: 이유 }` 이다
 */
export const seedTargets = ({ before, after, removed, added }) =>
{
    const results = [targetsIn(before, removed), targetsIn(after, added)];
    const unknown = results.find((result) => result.unknown !== undefined);

    if (unknown !== undefined)
    {
        return unknown;
    }

    const union = (key) => [...new Set(results.flatMap((result) => result[key]))].sort();

    return { tables: union("tables"), updated: union("updated"), deleted: union("deleted") };
};

/** 앱의 롤이 읽지 않아도 모든 화면에 닿는 스키마다. 로그인이 `auth` 를 거친다 */
export const EVERY_APP_SCHEMAS = new Set(["auth", "storage"]);

/**
 * 표를 읽을 수 있는 롤이다. 표를 직접 읽거나, 표에 기대는 뷰(겹친 뷰까지)를 읽거나, 본문에 표의 이름이 적힌 SECURITY DEFINER
 * 함수를 호출할 수 있으면 읽는 것으로 센다. 함수는 이름 글자로만 선택하므로 넓게 잡힌다
 */
export const READERS_SQL = `
    with recursive dependents(rel) as (
        select $1::regclass
        union
        select r.ev_class
          from dependents d
          join pg_depend dep on dep.refobjid = d.rel and dep.classid = 'pg_rewrite'::regclass
          join pg_rewrite r on r.oid = dep.objid
         where r.ev_class <> d.rel
    )
    select role
      from unnest($2::text[]) as role
     where exists (select 1 from dependents where has_any_column_privilege(role, rel, 'SELECT'))
        or exists (
            select 1
              from pg_proc p
              join pg_namespace n on n.oid = p.pronamespace
             where p.prosecdef
               and n.nspname not in ('pg_catalog', 'information_schema', 'auth', 'storage', 'extensions', 'graphql', 'vault', 'pgsodium')
               and has_function_privilege(role, p.oid, 'EXECUTE')
               and p.prosrc ~* ('\\m' || $3 || '\\M'))`;

/** 부모 행의 키를 바꾸거나(`$2`) 행을 삭제할 때(`$3`) 행이 함께 바뀌는 자식 표다(cascade · set null · set default) */
const CASCADE_SQL = `
    select n.nspname || '.' || r.relname as child
      from pg_constraint c
      join pg_class r on r.oid = c.conrelid
      join pg_namespace n on n.oid = r.relnamespace
     where c.contype = 'f'
       and c.confrelid = $1::regclass
       and (($2 and c.confupdtype in ('c', 'n', 'd')) or ($3 and c.confdeltype in ('c', 'n', 'd')))`;

/** 표에 걸린 트리거 함수의 본문이다. 그 본문이 쓰는 표도 시드가 닿는 표다 */
const TRIGGER_SQL = `
    select p.prosrc
      from pg_trigger t
      join pg_proc p on p.oid = t.tgfoid
     where t.tgrelid = $1::regclass and not t.tgisinternal`;

export const quoteName = (table) => table.split(".").map((part) => `"${part.replaceAll("\"", "\"\"")}"`).join(".");

/**
 * 바뀐 시드 파일마다 그 변경을 읽는 앱이다. 파일 → `{ apps, tables }` 이고, 닿는 앱을 알 수 없으면 `{ unknown }` 이다.
 * `roles` 는 앱 이름 → 접속 롤이다(`scripts/pr-check.config.mjs` 의 `stack.roles`).
 * `query(sql, params)` 는 로컬 DB 에 소유자로 붙은 질의이고 `diffOf(file)` · `beforeOf(file)` · `afterOf(file)` 는
 * 기준과 비교한 diff 와 옛 내용과 새 내용이다
 */
export const seedReaders = async ({ files, roles: appRoles, query, diffOf, beforeOf, afterOf }) =>
{
    const result = new Map();

    for (const file of files)
    {
        const { removed, added } = changedLines(diffOf(file));
        const before = beforeOf(file);
        const after = afterOf(file);
        // 새 파일과 삭제한 파일은 diff 의 줄 번호 대신 파일 전체를 센다
        const whole = (text) => new Set(text === undefined ? [] : text.split("\n").map((_, index) => index + 1));
        const targets = seedTargets({
            before,
            after,
            removed: after === undefined ? whole(before) : removed,
            added: before === undefined ? whole(after) : added,
        });

        if (targets.unknown !== undefined)
        {
            result.set(file, { unknown: targets.unknown });
            continue;
        }

        const tables = new Set(targets.tables);
        const updated = new Set(targets.updated);
        const deleted = new Set(targets.deleted);
        const queue = [...tables];
        const apps = new Set();
        let unknown;

        while (queue.length > 0 && unknown === undefined)
        {
            const table = queue.shift();
            const [schema, name] = table.split(".");

            if (EVERY_APP_SCHEMAS.has(schema))
            {
                unknown = `${table} 는 모든 앱의 로그인에 닿음`;
                break;
            }

            const exists = (await query("select to_regclass($1) is not null as present", [quoteName(table)])).rows[0].present;

            if (!exists)
            {
                unknown = `${table} 가 로컬 DB 에 없음`;
                break;
            }

            const readers = await query(READERS_SQL, [quoteName(table), Object.values(appRoles), escapeRegExp(name)]);
            const roles = new Set(readers.rows.map((row) => row.role));

            Object.entries(appRoles).filter(([, role]) => roles.has(role)).forEach(([app]) => apps.add(app));

            const triggered = (await query(TRIGGER_SQL, [quoteName(table)])).rows.flatMap(({ prosrc }) => writtenTables(prosrc));
            // 행을 더하기만 한 표는 자식 표를 바꾸지 않는다
            const cascaded = updated.has(table) || deleted.has(table)
                ? (await query(CASCADE_SQL, [quoteName(table), updated.has(table), deleted.has(table)])).rows.map(({ child }) => child)
                : [];

            for (const next of [...triggered, ...cascaded])
            {
                if (!tables.has(next))
                {
                    tables.add(next);
                    queue.push(next);
                }
            }
        }

        result.set(file, unknown === undefined ? { apps, tables: [...tables].sort() } : { unknown });
    }

    return result;
};
