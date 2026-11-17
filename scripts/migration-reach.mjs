/**
 * 마이그레이션의 변경이 어느 표에 닿고, 그 표를 어느 앱이 읽는지 찾는다. `pr:check` 의 e2e 칸이 칸 하나를 더한 마이그레이션에서
 * 모든 앱의 스펙을 다 실행되지 않고 그 표를 읽는 앱의 스펙만 전체를 실행하게 하려는 것이다. 시드의 짝은 `seed-reach.mjs` 다.
 *
 *   1. `migrationTargets` 는 파일의 문마다 닿는 표와 권한을 받는 롤을 모은다. 순수 함수라 `migration-reach.test.mjs` 가 테스트한다.
 *   2. `migrationReaders` 는 그 표를 로컬 DB 에 물어 앱마다 읽을 수 있는지 본다. `pr:check` 가 시작하기 전에 빠진 마이그레이션을
 *      부으므로 DB 는 이번 PR 의 모양이다. 롤이 그 표(또는 그 표에 기대는 뷰나 SECURITY DEFINER 함수)를 읽지 못하면 그 앱의
 *      화면은 그 변경을 보지 못한다.
 *
 * ⚠ **모르면 모든 앱을 실행한다.** 표 하나로 좁힐 수 없는 문(스키마 · 함수 · 타입 · `do` 블록 · 삭제하기 · 권한 거두기)이 하나라도
 *    있으면 그 파일은 `{ unknown }` 이다. 마이그레이션은 앱이 무엇을 읽는지를 바꾸므로 시드보다 더 넓게 잡는다.
 * ⚠ **트리거와 `search_path` 도 모른다.** 트리거 함수는 다른 표에 쓸 수 있고, `search_path` 를 바꾸면 스키마 이름 없는 표를
 *    `public` 으로 읽을 수 없다.
 * ⚠ **권한을 주는 문은 받는 롤의 앱을 센다.** 쓰기만 받은 롤은 표를 읽지 못해도 그 화면이 쓰기를 호출한다.
 */
import { EVERY_APP_SCHEMAS, NEUTRAL, READERS_SQL, escapeRegExp, quoteName, splitName, splitStatements } from "./seed-reach.mjs";

const NAME = String.raw`((?:"[^"]+"|[A-Za-z_][\w$]*)(?:\.(?:"[^"]+"|[A-Za-z_][\w$]*))?)`;
const NAMES = String.raw`(${NAME.slice(1, -1)}(?:\s*,\s*${NAME.slice(1, -1)})*)`;

/** 표 하나에 닿는 문이다. 첫 그룹이 그 표의 이름이다 */
const TABLE_STATEMENTS = [
    new RegExp(String.raw`^\s*create\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?${NAME}`, "i"),
    new RegExp(String.raw`^\s*alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${NAME}(?![\s\S]*\brename\s+to\b)`, "i"),
    new RegExp(String.raw`^\s*create\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?(?:${NAME}\s+)?on\s+(?:only\s+)?${NAME}`, "i"),
    new RegExp(String.raw`^\s*(?:create|alter)\s+policy\s+${NAME}\s+on\s+${NAME}`, "i"),
    new RegExp(String.raw`^\s*create\s+(?:or\s+replace\s+)?view\s+${NAME}`, "i"),
    new RegExp(String.raw`^\s*insert\s+into\s+${NAME}`, "i"),
    new RegExp(String.raw`^\s*update\s+(?:only\s+)?${NAME}`, "i"),
];
/** 표에 권한을 주는 문이다. 표 목록과 받는 롤 목록을 읽는다. `on schema` · `on function` · `on all tables` 는 여기에 걸리지 않는다 */
const GRANT = new RegExp(String.raw`^\s*grant\s+[\s\S]+?\s+on\s+(?:table\s+)?${NAMES}\s+to\s+([\s\S]+?)(?:\s+with\s+grant\s+option)?\s*$`, "i");
/** 동작을 바꾸지 않는 문이다. 주석은 화면에 닿지 않는다 */
const HARMLESS = /^\s*comment\s+on\b/i;

const lastName = (match) => match.filter((part) => part !== undefined).slice(1).pop();
const qualified = (name) =>
{
    const parts = splitName(name);

    return parts.length === 1 ? `public.${parts[0]}` : parts.join(".");
};
const short = (code) => code.trim().replace(/\s+/g, " ").slice(0, 80);

/**
 * 마이그레이션 파일 하나가 닿는 표와 권한을 받는 롤이다. 좁힐 수 없으면 `{ unknown: 이유 }` 이다
 */
export const migrationTargets = (text) =>
{
    // 문을 자르면 문자열이 삭제돼 `set_config('search_path', …)` 를 알아볼 수 없으므로 파일 텍스트에서 찾는다.
    // 주석에 적힌 이름도 걸리지만 모르는 쪽으로 넓게 잡는 것이라 괜찮다
    if (/\bsearch_path\b/i.test(text))
    {
        return { unknown: "search_path 를 바꾸면 스키마 이름 없는 표를 public 으로 읽을 수 없음" };
    }

    const tables = new Set();
    const grantees = new Set();

    for (const { code } of splitStatements(text))
    {
        if (NEUTRAL.test(code) || HARMLESS.test(code))
        {
            continue;
        }

        const grant = GRANT.exec(code);

        if (grant !== null)
        {
            grant[1].split(",").map((name) => name.trim()).forEach((name) => tables.add(qualified(name)));
            grant[grant.length - 1].split(",").map((role) => role.trim().replace(/^"|"$/g, "")).forEach((role) => grantees.add(role));
            continue;
        }

        const match = TABLE_STATEMENTS.map((pattern) => pattern.exec(code)).find((found) => found !== null);

        if (match === undefined)
        {
            return { unknown: `표 하나로 좁힐 수 없는 문: ${short(code)}` };
        }

        tables.add(qualified(lastName(match)));
    }

    return { tables: [...tables].sort(), grantees: [...grantees].sort() };
};

/**
 * 바뀐 마이그레이션 파일마다 그 변경을 읽는 앱이다. 파일 → `{ apps, tables }` 이고, 닿는 앱을 알 수 없으면 `{ unknown }` 이다.
 * `roles` 는 앱 이름 → 접속 롤, `query(sql, params)` 는 로컬 DB 에 소유자로 붙은 질의, `afterOf(file)` 는 새 내용이다
 */
export const migrationReaders = async ({ files, roles: appRoles, query, afterOf }) =>
{
    const result = new Map();

    for (const file of files)
    {
        const text = afterOf(file);

        if (text === undefined)
        {
            result.set(file, { unknown: "마이그레이션 파일을 삭제하거나 이름을 바꿈" });
            continue;
        }

        const targets = migrationTargets(text);

        if (targets.unknown !== undefined)
        {
            result.set(file, targets);
            continue;
        }

        const apps = new Set(Object.entries(appRoles).filter(([, role]) => targets.grantees.includes(role)).map(([app]) => app));
        let unknown;

        for (const table of targets.tables)
        {
            const [schema, name] = table.split(".");

            if (EVERY_APP_SCHEMAS.has(schema))
            {
                unknown = `${table} 는 모든 앱의 로그인에 닿음`;
                break;
            }

            if (!(await query("select to_regclass($1) is not null as present", [quoteName(table)])).rows[0].present)
            {
                unknown = `${table} 가 로컬 DB 에 없음`;
                break;
            }

            const readers = await query(READERS_SQL, [quoteName(table), Object.values(appRoles), escapeRegExp(name)]);
            const roles = new Set(readers.rows.map((row) => row.role));

            Object.entries(appRoles).filter(([, role]) => roles.has(role)).forEach(([app]) => apps.add(app));
        }

        result.set(file, unknown === undefined ? { apps, tables: targets.tables } : { unknown });
    }

    return result;
};
