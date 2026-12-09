/**
 * 화면 글과 아이콘 직접 import 를 바뀐 파일에서만 찾고, e2e 테스트 수를 예외 목록과 견준다
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { config, COPY_PATTERN, repoRoot, run, SCREEN_DIRS, SCREEN_PATTERN } from "./context.mjs";
import { raisedWithoutWhy } from "../../packages/shared/scripts/check-e2e.mjs";

/** 아이콘을 직접 선택하는 라이브러리다(config.icons.libraries). 화면은 디자인 시스템의 아이콘 이름만 쓴다 */
export const ICON_LIBRARY = config.icons == null
    ? undefined
    : new RegExp(`from\\s+["'](${config.icons.libraries.join("|")})["']`);

/**
 * 이번에 **더한 줄**에서 아이콘 라이브러리를 직접 호출하는 자리를 찾는다. 이미 있던 import 는 세지 않는다.
 * 그것까지 막으면 그 파일을 고치는 PR 마다 남의 빚을 갚아야 한다. 추적하지 않는 새 파일은 통째로 더한 줄이다.
 */
export const iconScan = (base, files) =>
{
    if (ICON_LIBRARY === undefined)
    {
        return { state: "pass", detail: "이 저장소는 아이콘 규칙을 쓰지 않음(config.icons 가 없음)" };
    }

    const screen = (file) => SCREEN_PATTERN.test(file);
    const mergeBase = run("git", ["merge-base", base, "HEAD"], { quiet: true }).stdout.trim();
    const diff = run("git", ["diff", "-U0", mergeBase, "--", ...SCREEN_DIRS], { quiet: true }).stdout;
    const hits = [];
    let file = "";

    for (const line of diff.split("\n"))
    {
        if (line.startsWith("+++ "))
        {
            file = line.replace(/^\+\+\+ (b\/)?/, "");
        }
        else if (line.startsWith("+") && screen(file) && ICON_LIBRARY.test(line))
        {
            hits.push(file);
        }
    }

    const untracked = run("git", ["ls-files", "--others", "--exclude-standard"], { quiet: true }).stdout.split("\n");

    for (const path of untracked.filter((path) => screen(path) && files.includes(path)))
    {
        if (ICON_LIBRARY.test(readFileSync(join(repoRoot, path), "utf8")))
        {
            hits.push(path);
        }
    }

    const unique = [...new Set(hits)];

    return unique.length === 0
        ? { state: "pass", detail: "더한 줄에 아이콘 라이브러리 직접 import 없음" }
        : { state: "fail", detail: `${config.icons.hint ?? "디자인 시스템의 아이콘"} 대신 라이브러리를 직접 부름: ${unique.join(", ")}` };
};

export const copyScan = (files) =>
{
    if (config.copy == null)
    {
        return { state: "pass", detail: "이 저장소는 화면 글 검사기를 쓰지 않음(config.copy 가 없음)" };
    }

    const screenFiles = files.filter((file) => COPY_PATTERN.test(file) && existsSync(join(repoRoot, file)));

    if (screenFiles.length === 0)
    {
        return { state: "pass", detail: "화면 파일이 바뀌지 않음" };
    }

    const roots = [...new Set(screenFiles.map((file) => file.split("/").slice(0, 3).join("/")))];
    const { output } = run(config.copy.command[0], [...config.copy.command.slice(1), ...roots], { quiet: true });
    const hits = output.split("\n").filter((line) => screenFiles.some((file) => line.startsWith(`${file}:`)));

    if (hits.length === 0)
    {
        return { state: "pass", detail: `바뀐 화면 파일 ${screenFiles.length}개에 지적 없음` };
    }

    console.log(`\n── 화면 글 ──\n${hits.join("\n")}`);

    return { state: "fail", detail: `바뀐 화면 파일에 ${hits.length}곳. \`scan-copy.mjs\` 출력을 봅니다` };
};

/** 예외 목록 파일 하나의 테스트 합계. 기준 브랜치에 예외 목록이 없으면 `undefined` 다 */
const parseBudget = (text) =>
{
    try
    {
        return JSON.parse(text);
    }
    catch
    {
        return undefined;
    }
};

/** 기준 브랜치에서 옮긴 파일(지금 경로 → 옛 경로). git 이 내용이 비슷하다고 본 이름 바꿈(`R`)만 담는다 */
const renamedSince = (base) =>
    new Map(
        run("git", ["diff", "--name-status", "-M", `${base}...HEAD`], { quiet: true }).stdout
            .split("\n")
            .map((line) => line.split("\t"))
            .filter((parts) => parts.length === 3 && parts[0].startsWith("R"))
            .map(([, from, to]) => [to, from]),
    );

const budgetTotal = (budget) => (budget === undefined ? undefined : Object.values(budget).reduce((sum, entry) => sum + entry.tests, 0));

/**
 * e2e 테스트 수가 예외 목록을 넘지 않는가(config.e2eBudget). 바뀐 파일과 상관없이 늘 실행된다. 늘어난 스펙은 예외 목록을 손으로 고쳐야 지나가므로
 * 그 고침이 PR 의 차이에 드러난다. 기준 브랜치의 예외 목록과 견준 합계를 함께 적어, 이 PR 이 e2e 를 몇 개 더하거나 걷었는지 표에서 보인다.
 * 기준 브랜치보다 늘린 줄에 `why` 가 없으면 실패한다(`raisedWithoutWhy`). 옮긴 스펙은 옛 경로의 줄과 견준다.
 */
export const e2eBudgetScan = (base) =>
{
    if (config.e2eBudget == null)
    {
        return { state: "pass", detail: "이 저장소는 e2e 예외 목록을 쓰지 않음(config.e2eBudget 이 없음)" };
    }

    const { command, budget } = config.e2eBudget;
    const { ok, output } = run(command[0], command.slice(1), { quiet: true });
    const nowBudget = parseBudget(readFileSync(join(repoRoot, budget), "utf8"));
    const beforeBudget = parseBudget(run("git", ["show", `${base}:${budget}`], { quiet: true }).stdout);
    const now = budgetTotal(nowBudget);
    const before = budgetTotal(beforeBudget);
    const delta = before === undefined || now === undefined || before === now ? "" : ` · 예외 목록 ${before} → ${now}개`;
    const missingWhy = nowBudget === undefined ? [] : raisedWithoutWhy(beforeBudget, nowBudget, renamedSince(base));

    if (ok && missingWhy.length === 0)
    {
        return { state: "pass", detail: `${output.trim().split("\n")[0]}${delta}` };
    }

    if (ok)
    {
        return { state: "fail", detail: `늘린 줄에 why 가 없다: ${missingWhy.join(", ")}${delta}. 아래층이 볼 수 없는 무엇을 재는지 적는다` };
    }

    console.log(`\n── e2e 예외 목록 ──\n${output.trim()}`);

    return { state: "fail", detail: `예외 목록과 어긋남${delta}. \`check-e2e.mjs\` 출력을 봅니다` };
};

/**
 * 「녹화」 칸(2026-11-09). 시나리오가 바뀌었거나 테이프가 없는 이름이 있으면 실패다. 고치는 길은 에이전트가 `npm run record -- <이름>` 으로 다시 뜨는 것이다
 */
export const tapeScan = () =>
{
    if (config.tapes == null)
    {
        return { state: "pass", detail: "이 저장소는 테이프를 쓰지 않음(config.tapes 가 없음)" };
    }

    const { command } = config.tapes;
    const { ok, output } = run(command[0], command.slice(1), { quiet: true });
    const lines = output.trim().split("\n");

    if (ok)
    {
        return { state: "pass", detail: lines.at(-1) ?? "" };
    }

    console.log(`\n── 녹화 ──\n${output.trim()}`);

    return { state: "fail", detail: `${lines.filter((line) => line.startsWith("- ")).map((line) => line.slice(2)).join(" · ")}. npm run record -- <이름> 으로 다시 뜹니다` };
};
