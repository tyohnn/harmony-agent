import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * e2e 테스트 수를 예외 목록(`e2e-budget.json`)과 견준다.
 *
 * e2e 는 도커와 브라우저가 필요해 가장 비싸고, 실패해도 어느 규칙이 깨졌는지 말해 주지 않는다. 그래서 「같은 사실을 두
 * 층에서 재지 않는다」와 「e2e 는 아래층이 볼 수 없는 것만」을 글로만 두면 화면을 만들 때마다 기본 화면 확인이 하나씩
 * 쌓인다(`.claude/rules/testing.md`). 이 검사는 그 쌓임을 PR 에 드러낸다.
 *
 * - 스펙의 테스트가 예외 목록보다 많거나 예외 목록에 없는 스펙이 생기면 실패한다.
 * - 예외 목록보다 적어졌으면 실패하고 `--write` 로 예외 목록을 줄이라고 알린다. 줄인 것이 다시 늘어나지 않게 하려는 것이다.
 *   `--write` 는 줄이거나 사라진 스펙을 삭제하기만 하고 늘리지 않는다.
 *
 * ⚠ **예외 목록을 늘리는 길은 손으로 고치는 것 하나다.** 그 스펙의 줄에 `why` 를 적는다. 아래층이 볼 수 없는 무엇을 재는지와,
 *    같은 규칙을 이미 재는 아래층 테스트의 이름을 쓴다. 검사는 `why` 가 비었는지만 보고, 맞는 말인지는 PR 에서 사람과
 *    `convention-reviewer` 가 본다. `why` 칸을 빠뜨린 채 수만 늘린 것은 기준 브랜치와 견주는 `pr:check` 가 잡는다
 *    (`raisedWithoutWhy`). 다른 예외 목록(크기 · 두 테넌트)과 달리 늘 수 있는 이유는 새 기능에 정말 필요한 e2e 가 있어서다.
 * ⚠ **테스트는 이름이 아니라 호출하는 꼴로 센다.** `test(` · `test.only(` · `test.skip(` · `test.fixme(` 가 하나씩이고
 *    `test.describe` · `test.beforeEach` · `test.step` 같은 묶음과 준비는 세지 않는다. 표를 실행하며 `test(` 을 호출하면 한 줄로 세므로
 *    표의 줄을 늘리는 것은 잡지 못한다. 그것도 PR 에서 본다.
 */

/** 테스트 하나를 세우는 부름. 앞이 점이나 이름이면(`page.test(`, `contest(`) 세지 않는다 */
const TEST_CALL = /(?<![\w.])test(?:\.(?:only|skip|fixme|fail))?\s*\(/g;

/** 파일 하나의 e2e 테스트 수 */
export const countTests = (text) =>
{
    // 주석 속의 `test(` 는 세지 않는다
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

    return [...code.matchAll(TEST_CALL)].length;
};

/**
 * 판정. `counts` 는 스펙 경로 → 지금 수, `budget` 은 예외 목록(스펙 경로 → `{ tests, why? }`)다. 오류가 하나라도 있으면 실패다.
 */
export const judgeE2e = (counts, budget) =>
{
    const errors = [];

    for (const [spec, count] of counts)
    {
        const entry = budget[spec];

        if (entry === undefined)
        {
            errors.push(`${spec}: 예외 목록에 없는 새 스펙이다(${count}개). 아래층이 볼 수 없는 것인지 먼저 보고, 남긴다면 예외 목록에 줄과 why 를 더한다`);
        }
        else if (count > entry.tests)
        {
            errors.push(`${spec}: e2e 가 ${entry.tests} → ${count}개로 늘었다. 아래층으로 내릴 수 없는 것만 남기고, 남긴다면 예외 목록의 수를 고치고 why 를 적는다`);
        }
        else if (count < entry.tests)
        {
            errors.push(`${spec}: e2e 가 ${entry.tests} → ${count}개로 줄었다. --write 로 예외 목록을 줄인다`);
        }
    }

    for (const [spec, entry] of Object.entries(budget))
    {
        if (!counts.has(spec))
        {
            errors.push(`${spec}: 예외 목록에 있지만 스펙이 없다. --write 로 예외 목록에서 삭제한다`);
        }
        else if (entry.why !== undefined && entry.why.trim() === "")
        {
            errors.push(`${spec}: why 가 비었다. 아래층이 볼 수 없는 무엇을 재는지 적는다`);
        }
    }

    return errors;
};

/**
 * 기준 브랜치의 예외 목록(`before`)과 견줘 수를 늘렸거나 새로 더했는데 `why` 가 없는 줄. `pr:check` 의 「e2e 예외 목록」 칸이 호출한다.
 *
 * ⚠ `judgeE2e` 는 디스크만 보므로 `why` 칸이 아예 없는 줄과 처음부터 있던 줄을 가르지 못한다. 늘렸는지는 기준 브랜치만 안다.
 *    기준 브랜치에 예외 목록이 없으면(`undefined`) 견주지 않는다.
 *    `renamed`(지금 경로 → 기준 브랜치의 경로)는 git 이 옮겼다고 본 스펙이다. 옮긴 스펙은 옛 경로의 수와 견주어, 앱 폴더를 옮긴 것만으로
 *    모든 줄이 「새로 더한 줄」이 되지 않게 한다.
 */
export const raisedWithoutWhy = (before, now, renamed = new Map()) =>
    before === undefined
        ? []
        : Object.entries(now)
            .filter(([spec, entry]) => entry.tests > (before[renamed.get(spec) ?? spec]?.tests ?? 0) && (entry.why ?? "").trim() === "")
            .map(([spec]) => spec);

/** 예외 목록을 줄인다. 줄어든 스펙의 수만 낮추고 사라진 스펙을 삭제한다. 새 스펙과 늘어난 스펙은 건드리지 않는다 */
export const shrinkBudget = (counts, budget) =>
    Object.fromEntries(
        Object.entries(budget)
            .filter(([spec]) => counts.has(spec))
            .map(([spec, entry]) => [spec, { ...entry, tests: Math.min(entry.tests, counts.get(spec)) }])
            .sort(([a], [b]) => a.localeCompare(b)),
    );

const walk = (dir, found = []) =>
{
    for (const entry of readdirSync(dir, { withFileTypes: true }))
    {
        const full = join(dir, entry.name);

        if (entry.isDirectory())
        {
            walk(full, found);
        }
        else if (entry.name.endsWith(".spec.ts"))
        {
            found.push(full);
        }
    }

    return found;
};

/** `apps/*\/e2e` 의 스펙마다 테스트 수를 센다 */
const collect = (repoRoot) =>
{
    const counts = new Map();

    for (const app of readdirSync(join(repoRoot, "apps")).sort())
    {
        const dir = join(repoRoot, "apps", app, "e2e");

        if (!existsSync(dir))
        {
            continue;
        }

        for (const file of walk(dir).sort())
        {
            counts.set(relative(repoRoot, file), countTests(readFileSync(file, "utf8")));
        }
    }

    return counts;
};

const main = () =>
{
    const here = dirname(fileURLToPath(import.meta.url));
    const repoRoot = resolve(here, "../../..");
    const budgetPath = join(here, "e2e-budget.json");
    const budget = existsSync(budgetPath) ? JSON.parse(readFileSync(budgetPath, "utf8")) : {};
    const counts = collect(repoRoot);
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);

    if (process.argv.includes("--write"))
    {
        const next = shrinkBudget(counts, budget);
        const before = Object.values(budget).reduce((sum, entry) => sum + entry.tests, 0);
        const after = Object.values(next).reduce((sum, entry) => sum + entry.tests, 0);

        writeFileSync(budgetPath, JSON.stringify(next, null, 4) + "\n");
        console.log(`e2e 예외 목록을 다시 썼다 (${before} → ${after}개).`);

        return;
    }

    const errors = judgeE2e(counts, budget);

    console.log(`e2e 스펙 ${counts.size}개, 테스트 ${total}개.`);

    if (errors.length === 0)
    {
        return;
    }

    for (const error of errors)
    {
        console.error(`  ✗ ${error}`);
    }

    process.exit(1);
};

if (process.argv[1] === fileURLToPath(import.meta.url))
{
    main();
}
