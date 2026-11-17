/**
 * 마이그레이션 SQL 을 읽는 순수 함수. 무엇을 부을지 선택하고, 문 단위로 나누고, 막혔을 때의 보고를 만들고, 직전 코드와 함께
 * 실행되지 못하는 바꿈(두 단계 삭제 규칙)을 찾는다. 바깥에 닿지 않아 `migration-rehearsal.test.mjs` 가 테스트한다
 */

// ---------------------------------------------------------------------------------------------------------------------------------
// 무엇을 부을지
// ---------------------------------------------------------------------------------------------------------------------------------

export const migrationVersion = (file) => file.split("_")[0];

/**
 * 저장소의 마이그레이션 파일과 원격의 DB(`schema_migrations.version`)를 비교한다. `pending` 은 DB 에 없는 파일이고
 * 버전 번호 순이다. `missingInRepo` 는 DB 에만 있는 버전이다. 저장소에서 삭제했거나 이름을 바꾼 마이그레이션이라 따로 알린다
 */
export const pendingMigrations = (files, applied) =>
{
    const appliedSet = new Set(applied);
    const sql = files.filter((file) => file.endsWith(".sql")).sort();
    const versions = new Set(sql.map(migrationVersion));

    return {
        replay: sql.filter((file) => appliedSet.has(migrationVersion(file))),
        pending: sql.filter((file) => !appliedSet.has(migrationVersion(file))),
        missingInRepo: [...appliedSet].filter((version) => !versions.has(version)).sort(),
    };
};

/**
 * 줄 첫머리의 `create role 이름 ...;` 을 「없으면 만든다」로 감싼다. DO 블록 안에서 들여 쓴 `create role` 은 이미 가드가
 * 있으므로 건드리지 않는다. 문 안의 줄바꿈을 그대로 두어 파일의 줄 번호가 바뀌지 않는다
 */
export const guardRoleCreation = (sql) =>
    sql.replace(/^create\s+role\s+("?[\w]+"?)([^;]*);/gim, (statement, name) =>
    {
        // 따옴표 없는 이름은 Postgres 가 소문자로 적는다
        const bare = name.startsWith("\"") ? name.replace(/"/g, "") : name.toLowerCase();

        return `do $rehearsal$ begin if not exists (select from pg_roles where rolname = '${bare}') then ${statement} end if; end $rehearsal$;`;
    });

// ---------------------------------------------------------------------------------------------------------------------------------
// SQL 문 나누기
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * SQL 을 문 단위로 나눈다. 주석 · 문자열 · 달러 인용 안의 `;` 은 문을 끝내지 않는다. 각 문은 원문(`text`)과 주석과 문자열
 * 내용을 공백으로 삭제한 꼴(`code`)과 시작 · 끝 줄(1부터)을 갖는다. `code` 는 원문과 길이가 같아 위치를 그대로 옮길 수 있다
 */
export const splitStatements = (sql) =>
{
    const statements = [];
    let start = 0;
    let code = "";
    let index = 0;

    const lineAt = (offset) => sql.slice(0, offset).split("\n").length;
    const blank = (text) => text.replace(/[^\n]/g, " ");
    const push = (end) =>
    {
        const text = sql.slice(start, end);

        if (code.trim() !== "")
        {
            // 앞에 붙은 주석은 그 문에 들지 않는다. 주석을 삭제한 꼴의 앞 공백만큼 건너뛴다
            const lead = code.length - code.trimStart().length;
            statements.push({ text: text.slice(lead).trim(), code: code.slice(lead), startLine: lineAt(start + lead), endLine: lineAt(end) });
        }

        start = end + 1;
        code = "";
    };

    while (index < sql.length)
    {
        const rest = sql.slice(index);
        const dollar = rest.match(/^\$([A-Za-z_]\w*)?\$/);

        if (rest.startsWith("--"))
        {
            const end = rest.indexOf("\n");
            const length = end === -1 ? rest.length : end;
            code += blank(rest.slice(0, length));
            index += length;
        }
        else if (rest.startsWith("/*"))
        {
            const end = rest.indexOf("*/");
            const length = end === -1 ? rest.length : end + 2;
            code += blank(rest.slice(0, length));
            index += length;
        }
        else if (rest[0] === "'")
        {
            let end = 1;

            while (end < rest.length && !(rest[end] === "'" && rest[end + 1] !== "'"))
            {
                end += rest[end] === "'" ? 2 : 1;
            }

            code += `'${blank(rest.slice(1, end))}'`;
            index += end + 1;
        }
        else if (dollar)
        {
            const tag = dollar[0];
            const end = rest.indexOf(tag, tag.length);
            const length = end === -1 ? rest.length : end + tag.length;
            code += `${tag}${blank(rest.slice(tag.length, length - tag.length))}${tag}`;
            index += length;
        }
        else if (rest[0] === ";")
        {
            push(index);
            index += 1;
        }
        else
        {
            code += rest[0];
            index += 1;
        }
    }

    push(sql.length);

    return statements;
};

// ---------------------------------------------------------------------------------------------------------------------------------
// 막혔을 때의 보고
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * 오류 문장에서 행의 값을 삭제한다. 보고가 PR 본문에 붙으므로, Postgres 가 되풀이해 보여 주는 값(`Failing row contains (...)` ·
 * `Key (칸)=(값)` · `invalid input syntax ...: "값"`)이 거기 남으면 안 된다. 칸 이름과 원인은 남긴다
 */
export const redactValues = (text) =>
    (typeof text !== "string" ? text : text
        .replace(/Failing row contains \(.*\)\.?/gs, "Failing row contains (…).")
        .replace(/\)=\((.*?)\)( is| already)/g, ")=(…)$2")
        .replace(/: "(?:[^"\\]|\\.)*"/g, ": \"…\""));

/** 그 줄을 품은 SQL 문 하나. 문 사이의 빈 줄이면 다음 문을 준다 */
export const statementAt = (sql, line) =>
{
    const statements = splitStatements(sql);

    return statements.find((statement) => line >= statement.startLine && line <= statement.endLine)
        ?? statements.find((statement) => statement.startLine > line)
        ?? null;
};

/**
 * psql 의 출력에서 첫 오류를 읽는다. `psql:/경로/파일.sql:줄: ERROR:  원인` 다음 줄의 DETAIL · HINT 를 함께 모은다.
 * 오류가 없으면 null 이다
 */
export const parseFailure = (output) =>
{
    const lines = output.split("\n");
    const at = lines.findIndex((line) => /^psql:.*?:\d+: ERROR:/.test(line));

    if (at === -1)
    {
        const bare = lines.find((line) => /^ERROR:/.test(line));

        return bare === undefined ? null : { file: null, line: null, message: bare.replace(/^.*?ERROR:\s*/, ""), detail: null, hint: null };
    }

    const [, path, line, message] = lines[at].match(/^psql:(.*?):(\d+): ERROR:\s*(.*)$/);
    const follow = (label) =>
    {
        const found = lines.slice(at + 1, at + 6).find((next) => next.startsWith(`${label}:`));

        return found === undefined ? null : found.slice(label.length + 1).trim();
    };

    return { file: path.split("/").pop(), line: Number(line), message, detail: follow("DETAIL"), hint: follow("HINT") };
};

// ---------------------------------------------------------------------------------------------------------------------------------
// 두 단계 삭제 규칙
// ---------------------------------------------------------------------------------------------------------------------------------

const IDENT = String.raw`(?:"[^"]+"|[A-Za-z_][\w$]*)`;
const QUALIFIED = String.raw`${IDENT}(?:\s*\.\s*${IDENT})?`;
const unquote = (name) => name.replace(/\s+/g, "").replace(/"/g, "");
const bareName = (name) => unquote(name).split(".").pop();

/**
 * 마이그레이션 하나에서 직전 코드와 함께 실행되지 못하는 바꿈을 찾는다. 칸을 삭제하기 · 칸 이름 바꾸기 · 표 삭제하기 · 표 이름 바꾸기 ·
 * not null 걸기 · 칸 타입 바꾸기 · 뷰 · 함수 · 타입 · 스키마 삭제하기 · 다른 스키마로 옮기기다. 주석과 문자열 안의 텍스트는 세지 않는다. 돌려주는 것은 `{ kind, table, column?, to?, line }` 의 목록이다
 */
export const destructiveChanges = (sql) =>
{
    const found = [];

    for (const statement of splitStatements(sql))
    {
        const code = statement.code.replace(/\s+/g, " ").trim();
        const alter = code.match(new RegExp(String.raw`^alter table (?:if exists )?(?:only )?(${QUALIFIED})\s+(.*)$`, "is"));
        const drop = code.match(new RegExp(String.raw`^drop table (?:if exists )?(.+?)(?: cascade| restrict)?$`, "is"));

        if (drop)
        {
            for (const name of drop[1].split(","))
            {
                found.push({ kind: "drop table", table: unquote(name.trim()), line: statement.startLine });
            }
        }

        // 뷰 · 함수 · 타입 · 스키마를 삭제하는 것도 직전 코드가 호출하고 있으면 같은 사고다. 함수는 인자 목록을 떼고 이름만 본다
        const dropOther = code.match(/^drop (materialized view|view|function|procedure|type|domain|schema) (?:if exists )?(.+?)(?: cascade| restrict)?$/is);

        if (dropOther)
        {
            for (const name of dropOther[2].replace(/\([^)]*\)/g, "").split(","))
            {
                found.push({ kind: `drop ${dropOther[1].toLowerCase()}`, table: unquote(name.trim()), line: statement.startLine });
            }
        }

        const moved = code.match(new RegExp(String.raw`^alter (table|view|function|type) (?:if exists )?(${QUALIFIED})(?:\s*\([^)]*\))? set schema (${IDENT})`, "is"));

        if (moved)
        {
            found.push({ kind: `move ${moved[1].toLowerCase()}`, table: unquote(moved[2]), to: unquote(moved[3]), line: statement.startLine });
            continue;
        }

        if (!alter)
        {
            continue;
        }

        const table = unquote(alter[1]);
        const actions = alter[2];
        const rules = [
            [new RegExp(String.raw`\bdrop (?:column )?(?:if exists )?(${IDENT})`, "gi"), "drop column"],
            [new RegExp(String.raw`\brename (?:column )?(${IDENT}) to (${IDENT})`, "gi"), "rename column"],
            [new RegExp(String.raw`\balter (?:column )?(${IDENT}) set not null`, "gi"), "set not null"],
            [new RegExp(String.raw`\balter (?:column )?(${IDENT}) (?:set data )?type\b`, "gi"), "alter type"],
        ];

        const renameTable = actions.match(new RegExp(String.raw`^rename to (${IDENT})`, "i"));

        if (renameTable)
        {
            found.push({ kind: "rename table", table, to: unquote(renameTable[1]), line: statement.startLine });
            continue;
        }

        for (const [pattern, kind] of rules)
        {
            for (const match of actions.matchAll(pattern))
            {
                const column = unquote(match[1]);

                // `drop constraint` · `drop default` · `drop not null` 은 칸 삭제가 아니다
                if (kind === "drop column" && /^(constraint|default|not|identity|expression)$/i.test(column))
                {
                    continue;
                }

                found.push({ kind, table, column, ...(match[2] ? { to: unquote(match[2]) } : {}), line: statement.startLine });
            }
        }
    }

    return found;
};

/**
 * 바꿈 하나를 직전 코드에 대 본다. `search(word)` 는 그 낱말을 품은 코드 파일과 그 파일의 본문을 돌려준다. 칸은 그 칸 이름과
 * 표 이름이 한 파일에 함께 나오는 곳만 센다. 칸 이름만으로 세면 `source` 같은 흔한 이름이 저장소 전체에 걸린다.
 * 돌려주는 것은 그곳의 파일 목록이다. 비었으면 직전 코드가 이미 그것을 읽지 않는다는 뜻이라 경고하지 않는다
 */
export const readersOf = (change, search) =>
{
    const table = bareName(change.table);
    const word = change.column ?? table;
    const tablePattern = new RegExp(String.raw`\b${table}\b`);

    return search(word)
        .filter((hit) => change.column === undefined || tablePattern.test(hit.content))
        .map((hit) => hit.file);
};

/** set not null 과 타입 바꾸기는 읽는 코드보다 쓰는 코드가 문제라 낱말 대조로는 가리지 못한다. 그래서 항상 알리되 약하게 적는다 */
export const ALWAYS_NOTE = new Set(["set not null", "alter type"]);
