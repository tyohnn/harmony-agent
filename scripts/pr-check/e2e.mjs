/**
 * 앱 하나의 Playwright 를 실행하고 결과를 한 줄로 줄인다. 도중에 스택이 내려가면 그 실패를 코드의 것으로 적지 않는다
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

import { portOpen, repoRoot, run, RUNNER, STACK_PORTS } from "./context.mjs";
import { LAST_RUN_DIR, lastRunCopy } from "./state.mjs";

/** 계약 테스트와 e2e 가 붙는 포트(config.stack.ports)다. 하나도 적지 않았으면 스택이 필요 없는 저장소다 */
export const stackAlive = async () =>
{
    for (const port of STACK_PORTS)
    {
        if (!(await portOpen(port)))
        {
            return false;
        }
    }

    return true;
};

export const STACK_DOWN = "로컬 스택이 내려가 있음. 스택을 다시 올리고 같은 명령을 호출하면 여기서부터 이어 돕니다";

export const chromiumPath = () =>
{
    if (process.env.PLAYWRIGHT_CHROMIUM_PATH || !existsSync("/opt/pw-browsers"))
    {
        return process.env.PLAYWRIGHT_CHROMIUM_PATH;
    }

    const build = readdirSync("/opt/pw-browsers").filter((name) => name.startsWith("chromium-")).sort().pop();
    const candidate = build === undefined ? undefined : `/opt/pw-browsers/${build}/chrome-linux/chrome`;

    return candidate !== undefined && existsSync(candidate) ? candidate : undefined;
};

export const e2eApp = async (name, app, specs, onlyLastFailed) =>
{
    const busy = [];

    for (const port of app.ports)
    {
        if (await portOpen(port))
        {
            busy.push(port);
        }
    }

    if (busy.length > 0)
    {
        return { ok: false, summary: `${name}: 포트 ${busy.join(", ")} 에 지난 서버가 실행 중이어서 실행하지 않음` };
    }

    console.log(`\n── e2e ${name}${onlyLastFailed ? " (앞선 실행의 실패만)" : ""} ──`);
    const browser = chromiumPath();
    // 스펙 경로는 앱 폴더 기준이다. Playwright 는 위치 인자를 파일 이름의 부분 일치로 거른다
    const filters = specs === undefined ? [] : specs.map((spec) => spec.slice(`${app.dir}/`.length));
    // Playwright 는 실패한 검사를 `test-results/.last-run.json` 에 적는다. 지난 코드의 것이 남아 있으면 `--last-failed` 가
    // 엉뚱한 검사를 선택하므로 실행되기 전에 삭제하고, 이어 실행될 때만 이번 지문으로 남겨 둔 것을 되돌려 둔다
    const lastRun = join(repoRoot, app.dir, "test-results/.last-run.json");
    const saved = lastRunCopy(name);

    rmSync(lastRun, { force: true });

    if (onlyLastFailed)
    {
        mkdirSync(dirname(lastRun), { recursive: true });
        copyFileSync(saved, lastRun);
    }

    // 모노레포는 워크스페이스 이름으로, 패키지 하나짜리 저장소는 앱 폴더에서 호출한다
    const { ok, output } = run("npm", ["run", "e2e", ...(RUNNER === "npm" ? [] : ["-w", name]), "--", ...filters, ...(onlyLastFailed ? ["--last-failed"] : [])], {
        cwd: RUNNER === "npm" ? join(repoRoot, app.dir) : undefined,
        // 보고서에 넣을 사진을 남기게 한다. 통과한 검사도 마지막 화면을 찍는다(각 앱의 playwright.config.ts)
        env: { PR_CHECK_SHOTS: "1", ...(browser === undefined ? {} : { PLAYWRIGHT_CHROMIUM_PATH: browser }) },
    });

    // 스택이 죽은 실행의 목록은 남기지 않는다. 죽은 뒤에 실행되지 못한 검사가 빠져 있어서, 다음 실행이 그것을 읽으면 그 검사를
    // 건너뛴다. 사본이 없으면 다음 실행은 선택한 스펙을 모두 실행된다
    const stackDown = !ok && !(await stackAlive());

    mkdirSync(LAST_RUN_DIR, { recursive: true });
    rmSync(saved, { force: true });

    if (!stackDown && existsSync(lastRun))
    {
        copyFileSync(lastRun, saved);
    }

    const count = (word) => Number(output.match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0);
    const failedSpecs = [...new Set([...output.matchAll(/^\s+\d+\) \[\w+\] › (\S+?):\d+/gm)].map((match) => match[1]))];
    const summary = `${name}: ${specs === undefined ? "스펙 전체" : `스펙 ${specs.length}`}${onlyLastFailed ? " 가운데 앞선 실행의 실패만" : ""} · ${count("passed")} 통과`
        + (count("failed") > 0 ? `, ${count("failed")} 실패(${failedSpecs.join(", ")})` : "")
        + (count("flaky") > 0 ? `, ${count("flaky")} 흔들림` : "");

    // 실패한 뒤 스택이 없으면 그 실패는 코드가 아니라 스택의 것일 수 있다
    if (stackDown)
    {
        return { ok, stackDown: true, summary: `${summary}. 도중에 ${STACK_DOWN}` };
    }

    return { ok, summary };
};
