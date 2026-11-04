import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * CLAUDE.md 와 경로별 규칙 파일의 줄 수를 잰다.
 *
 * 뿌리 `CLAUDE.md` 는 모든 대화의 맨 앞에 통째로 실린다. 길수록 문맥을 더 쓰고 정작 그 작업에 걸리는 문장이
 * 묻힌다. 그래서 뿌리에는 모든 작업에 걸리는 문장만 두고, 나머지는 앱의 `CLAUDE.md` 나 `.claude/rules/` 나
 * 스킬로 보낸다(`docs/decisions/2026-10-30-CLAUDE-md-에는-모든-작업에-걸리는-것만-둔다.md`).
 *
 * ⚠ **뿌리의 상한은 대장으로 늘릴 수 없다.** 대장으로 늘리게 두면 줄을 더할 때마다 상한도 함께 올라가고,
 *    「이 문장이 모든 작업에 걸리는가」를 묻는 자리가 사라진다.
 *
 * ⚠ **규칙 파일은 머리에 `paths` 가 있어야 한다.** `paths` 가 없는 규칙은 모든 작업에 실리므로 뿌리의
 *    상한을 피해 가는 뒷문이 된다.
 *
 * 다른 파일은 대장(`claude-md-budget.json`)의 상한을 넘지 못한다. 상한보다 짧아지면 상한을 내리라고 알리고,
 * `--write` 로 대장을 지금 길이로 다시 쓴다. 상한은 내려가기만 한다.
 */
export const ROOT_CAP = 120;

export const DEFAULT_CAP = 200;

const ROOT = "CLAUDE.md";

const countLines = (text) => text.replace(/\n$/, "").split("\n").length;

const hasPaths = (text) =>
{
    const front = /^\uFEFF?---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, "\n"));

    if (front === null)
    {
        return false;
    }

    const lines = front[1].split("\n");
    const start = lines.findIndex((line) => /^paths:/.test(line));

    if (start === -1)
    {
        return false;
    }

    // 쉼표로 이은 한 줄이면 그 값이, 목록이면 그 아래의 항목이 경로다. 빈 목록(`[]`)은 경로가 없다
    const inline = lines[start].slice("paths:".length).trim();

    if (inline !== "")
    {
        return inline !== "[]" && inline !== '""' && inline !== "''";
    }

    for (const line of lines.slice(start + 1))
    {
        if (/^\s*#/.test(line) || line.trim() === "")
        {
            continue;
        }

        if (!/^\s+-/.test(line))
        {
            return false;
        }

        if (/^\s+-\s*\S/.test(line))
        {
            return true;
        }
    }

    return false;
};

const isRule = (path) => path.startsWith(".claude/rules/");

/** 파일들과 대장을 받아 실패와 알림을 돌려준다. 파일을 읽지 않는 순수 함수다 */
export const judgeClaudeMd = ({ files, budget }) =>
{
    const errors = [];
    const notices = [];

    for (const { path, text } of files)
    {
        const count = countLines(text);
        const cap = path === ROOT ? ROOT_CAP : budget[path] ?? DEFAULT_CAP;

        if (isRule(path) && !hasPaths(text))
        {
            errors.push(`${path}: 머리에 paths 가 없다. paths 가 없는 규칙은 모든 작업에 실린다`);
        }

        if (count > cap)
        {
            errors.push(`${path}: ${count}줄이 상한 ${cap}줄을 넘는다`);
        }
        else if (path !== ROOT && budget[path] !== undefined && count < budget[path])
        {
            notices.push(`${path}: 상한 ${budget[path]}줄을 ${count}줄로 내릴 수 있다`);
        }
    }

    const present = new Set(files.map((file) => file.path));

    for (const path of Object.keys(budget))
    {
        if (!present.has(path))
        {
            notices.push(`${path}: 파일이 없다. 대장에서 지운다`);
        }
    }

    return { errors, notices };
};

/**
 * 대장을 지금 길이에 맞춰 다시 쓴다. 적힌 상한을 내리거나 지우기만 하고 새 줄은 더하지 않는다.
 * 새 줄을 더하게 두면 기본 상한을 넘은 파일이 `--write` 한 번으로 통과하게 된다
 */
export const tightenBudget = ({ files, budget }) =>
{
    const counts = new Map(files.map(({ path, text }) => [path, countLines(text)]));
    const next = {};

    for (const [path, cap] of Object.entries(budget))
    {
        const count = counts.get(path);

        if (count !== undefined && count > DEFAULT_CAP)
        {
            next[path] = Math.min(count, cap);
        }
    }

    return next;
};

const SKIP_DIRS = new Set(["node_modules", ".next", "dist", ".turbo", ".git", ".vercel"]);

/** 저장소에서 CLAUDE.md 와 규칙 파일을 모은다. 작업 트리(`.claude/worktrees/`)는 남의 사본이라 건너뛴다 */
const collect = (repoRoot) =>
{
    const found = [];

    const walk = (dir) =>
    {
        for (const entry of readdirSync(dir, { withFileTypes: true }))
        {
            const full = join(dir, entry.name);
            const path = relative(repoRoot, full);

            if (entry.isDirectory())
            {
                if (!SKIP_DIRS.has(entry.name) && path !== join(".claude", "worktrees"))
                {
                    walk(full);
                }
            }
            else if (entry.name === "CLAUDE.md" || (path.startsWith(join(".claude", "rules") + "/") && entry.name.endsWith(".md")))
            {
                found.push({ path: path.split("\\").join("/"), text: readFileSync(full, "utf8") });
            }
        }
    };

    walk(repoRoot);

    return found.sort((a, b) => a.path.localeCompare(b.path));
};

const main = () =>
{
    const here = dirname(fileURLToPath(import.meta.url));
    const repoRoot = resolve(here, "../../..");
    const budgetPath = join(here, "claude-md-budget.json");
    const budget = existsSync(budgetPath) ? JSON.parse(readFileSync(budgetPath, "utf8")) : {};
    const files = collect(repoRoot);

    if (process.argv.includes("--write"))
    {
        const next = tightenBudget({ files, budget });

        writeFileSync(budgetPath, JSON.stringify(next, null, 4) + "\n");
        console.log(`대장을 다시 썼다 (${Object.keys(next).length}개).`);

        return;
    }

    const { errors, notices } = judgeClaudeMd({ files, budget });

    console.log(`CLAUDE.md 와 규칙 파일 ${files.length}개의 줄 수를 쟀다. 뿌리 상한 ${ROOT_CAP}줄, 나머지 기본 ${DEFAULT_CAP}줄.`);

    for (const notice of notices)
    {
        console.log(`  알림 ${notice}`);
    }

    if (errors.length === 0)
    {
        console.log("넘친 파일 없음.");

        return;
    }

    for (const error of errors)
    {
        console.error(`  ✗ ${error}`);
    }

    console.error("\n그 문장이 모든 작업에 걸리는지 묻는다. 아니면 앱의 CLAUDE.md · .claude/rules/ · 스킬로 보낸다.");
    process.exit(1);
};

if (process.argv[1] === fileURLToPath(import.meta.url))
{
    main();
}
