#!/usr/bin/env node

/**
 * PR 을 열기 전에 실행하는 로컬 점검이다. CLAUDE.md 「개발 과정」 3단계(`pr-check` 스킬)의 첫 걸음이 이 명령이다.
 *
 *   npm run pr:check                       # 기준 브랜치와 비교해 바뀐 것만
 *   npm run pr:check -- --base origin/main
 *   npm run pr:check -- --e2e full         # 바뀐 앱의 스펙을 모두 실행한다(통합 브랜치를 릴리스 브랜치에 올리기 전에 한 번)
 *   npm run pr:check -- --skip e2e="이유"   # 못 실행한 칸은 이유와 함께 표에 남는다
 *   npm run pr:check -- --foreign e2e="이유" # 기준 브랜치에서도 빨간 칸은 실행하되 「남의 빨강」으로 적는다
 *   npm run pr:check -- --fresh            # 앞선 실행의 결과를 이어 쓰지 않고 e2e 와 vercel build 를 처음부터 실행된다
 *
 * 이 저장소에 맞추는 값은 모두 `scripts/pr-check.config.mjs` 에 있다. 이 파일은 고치지 않는다.
 *
 * GitHub Actions CI 를 실행하지 않는 저장소에서 이 명령이 유일한 게이트다. 여기서 초록이 아니면 아무도 잡아 주지
 * 않는다. 칸은 열이고, 결과는 PR 본문에 그대로 붙일 마크다운 표로 찍는다. 같은 내용을
 * `.pr-check/result.md` 와 `progress-board` 가 읽는 꼴의 `.pr-check/result.json` 으로도 남기고, 사람이 한 장으로 읽는
 * `.pr-check/report.html` 을 그린다(`pr-check/report.mjs`). 리뷰어의 보고는 `npm run pr:review` 가 그 보고서에 더한다.
 *
 *   typecheck · lint · test · build
 *                             `turbo run <작업> --affected`(runner: "turbo") 또는 `npm run <작업>`(runner: "npm"). lint 는 이미 있던
 *                             위반을 `eslint-suppressions.json` 이 들고 있어 새 위반만 빨강이다. build 는 e2e 가 이미 지은 앱을 뺀다
 *   e2e                       바뀐 앱의 Playwright 중 바뀐 코드에 닿는 스펙만(`e2e-select.mjs`). 공용 패키지 · 마이그레이션 ·
 *                             앱 설정 · 레이아웃이 바뀌면 그 앱의 스펙 전체. 실행된 스펙과 이유는 표 아래에 적힌다
 *   e2e 예외 목록             e2e 테스트 수가 예외 목록(`e2e-budget.json`)을 넘지 않는가. 항상 실행된다(config.e2eBudget)
 *   vercel build              바뀐 앱마다 `vercel pull` 로 프리뷰 env 를 받아 Vercel 과 같은 빌드를 로컬에서 실행한다(config.vercel)
 *   화면 문구                    바뀐 파일에 걸린 화면 문구 검사기의 지적(config.copy)
 *   아이콘                     더한 줄이 디자인 시스템의 아이콘 대신 아이콘 라이브러리를 직접 호출하는가(config.icons)
 *   리허설                     마이그레이션을 고친 PR 에서 원격의 가린 데이터에 미리 붓는다(`migration-rehearsal.mjs`, config.rehearsal)
 *
 * 켜지 않은 칸(config 에 값이 없는 칸)은 「통과」로 적되 이유에 「이 저장소는 쓰지 않음」이 남는다. 빈칸으로 두지 않는다.
 *
 * ⚠ **로컬 스택이 실행 중이어야 한다**(config.stack). 계약 테스트와 e2e 가 거기 붙는다. 꺼져 있으면 도커 데몬과 스택을 먼저
 *    실행하고(`pr-check-stack.mjs`), 그래도 없으면 시작하지 않고 멈춘다. 스택 없이 돌려 「계약 테스트를 건너뛰었다」는 초록을
 *    만드는 것이 이 명령이 막으려는 일이다. 시작하기 전에 빠진 마이그레이션을 붓고, 시드가 바뀌었거나 앞선 e2e 가 행을
 *    남겼으면 DB 를 새로 올린다. 시드나 마이그레이션만 바뀐 PR 은 그 표를 읽는 앱의 스펙만 전체를 실행한다(`seed-reach.mjs` ·
 *    `migration-reach.mjs`).
 * ⚠ **e2e 는 앱 포트가 비어 있어야 한다.** Playwright 설정이 로컬에서는 실행 중인 서버를 다시 쓰므로, 지난 빌드의
 *    서버가 남아 있으면 이번 코드가 아니라 그 서버를 테스트한다. 포트가 차 있으면 그 앱의 e2e 를 실패로 적는다.
 * ⚠ **Vercel 은 config.vercel.nodeMajor 로 빌드한다.** 로컬 Node 가 다르면 표에 그 차이를 적는다. 빌드가 같아지는 것은
 *    파이프라인과 env 와 `vercel.json` 까지이고 Node 버전은 로컬의 것이다.
 *
 * 시간을 줄이는 장치가 셋이다. 어느 것도 검사를 덜 실행하지 않는다.
 *
 *   이어 실행하기   e2e 와 vercel build 의 결과를 코드의 지문과 함께 `.pr-check/state.json` 에 남긴다. 같은 코드로 다시 호출하면
 *                앞에서 통과한 앱은 그 결과를 그대로 적고, 실패한 앱은 앞에서 실패한 검사만(`--last-failed`) 다시 실행된다.
 *                도커가 e2e 도중에 죽어도 스택을 다시 올리고 같은 명령을 호출하면 멈춘 지점부터 이어진다. 코드가 한 줄이라도
 *                바뀌면 지문이 달라져 처음부터 실행된다
 *   스택 확인     앱마다 e2e 를 실행하기 전에 스택이 살아 있는지 본다. 죽었으면 남은 앱을 실행하지 않고 그 사실을 적는다.
 *                죽은 스택에 대고 수십 개가 시간 초과로 실패하기를 기다리지 않는다
 *   원격 캐시     `PR_CHECK_REMOTE_CACHE=1` 이면 클라우드 세션이 turbo 의 결과를 Vercel 원격 캐시로 나눠 쓴다. 세션마다 새
 *                컨테이너라 로컬 캐시가 항상 비어 있어, 바뀌지 않은 패키지의 typecheck 를 세션마다 다시 실행한다. 입력 해시가 같은
 *                작업만 받아 오므로 캐시가 검사를 바꾸지 않는다. ⚠ 기본은 꺼짐이다. Vercel 의 사용량과 비용에 닿는지 사람이
 *                정하기 전까지 켜지 않는다
 *
 * ⚠ **e2e 의 일꾼 수와 turbo 작업을 한데 실행하는 것은 측정해 보고 버렸다.** 4코어 컨테이너에서 e2e 를 일꾼 넷으로 실행하면
 *    5.6분이 6.4분이 되고 실패가 1에서 5로 늘었다. typecheck · test · build 를 turbo 한 번에 몰면 53초를 벌지만
 *    PDF 렌더 테스트가 부하에 시간 초과로 빨개졌다. turbo 칸을 차례로 실행되는 이유이다.
 * ⚠ **typecheck 를 바뀐 패키지에만 거는 것(`--only`)은 하지 않는다.** 빨라지지만 바뀐 타입에 기대는 위쪽 패키지가 깨진 것을
 *    놓친다. `--affected` 가 위쪽까지 실행된다.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { diskIo, readWorkspaces, selectSpecs } from "./e2e-select.mjs";
import { rehearsalCheck } from "./migration-rehearsal.mjs";
import { changedMigrationReaders, changedSeedReaders, ensureStack, markDbDirty, prepareDb, stackSettings, syncMigrations } from "./pr-check-stack.mjs";

import { config, E2E_APPS, repoRoot, run, RUNNER, VERCEL_NODE_MAJOR, VERCEL_ORG, VERCEL_PROJECTS } from "./pr-check/context.mjs";
import { e2eApp, STACK_DOWN, stackAlive } from "./pr-check/e2e.mjs";
import { copyScan, e2eBudgetScan, iconScan, tapeScan } from "./pr-check/scans.mjs";
import { writeReport } from "./pr-check/report-file.mjs";
import { codeFingerprint, emptyState, lastRunCopy, readState, writeState } from "./pr-check/state.mjs";
import { vercelBuild } from "./pr-check/vercel.mjs";

const CHECK_NAMES = ["typecheck", "test", "build", "e2e", "e2e 예외 목록", "vercel build", "화면 문구", "아이콘"];

const parseArgs = (argv) =>
{
    const options = { base: process.env.PR_CHECK_BASE ?? config.baseBranch ?? "origin/main", e2e: process.env.PR_CHECK_E2E ?? "affected", skip: new Map(), foreign: new Map(), fresh: false };

    for (let index = 0; index < argv.length; index += 1)
    {
        const arg = argv[index];

        if (arg === "--base")
        {
            const base = argv[index + 1] ?? "";

            // `-` 로 시작하는 값은 git 이 옵션으로 읽으므로 받지 않는다
            if (base === "" || base.startsWith("-"))
            {
                throw new Error("--base 에는 브랜치나 커밋을 넘깁니다(예: --base origin/main)");
            }

            options.base = base;
            index += 1;
        }
        else if (arg === "--e2e")
        {
            options.e2e = argv[index + 1] ?? "";
            index += 1;

            if (options.e2e !== "full" && options.e2e !== "affected")
            {
                console.error("--e2e 에는 full 이나 affected 를 적습니다(기본은 affected).");
                process.exit(2);
            }
        }
        else if (arg === "--fresh")
        {
            options.fresh = true;
        }
        else if (arg === "--skip" || arg === "--foreign")
        {
            const [name, ...reason] = (argv[index + 1] ?? "").split("=");
            const text = reason.join("=").trim();

            if (!CHECK_NAMES.includes(name))
            {
                console.error(`${arg} 의 칸 이름 「${name}」을 모릅니다. ${CHECK_NAMES.join(" · ")} 가운데 하나를 적습니다.`);
                process.exit(2);
            }

            if (text === "")
            {
                console.error(`${arg} ${name} 에 이유가 없습니다. ${arg} ${name}="이유" 꼴로 적습니다.`);
                process.exit(2);
            }

            (arg === "--skip" ? options.skip : options.foreign).set(name, text);
            index += 1;
        }
    }

    return options;
};

const changedFiles = (base) =>
{
    const committed = run("git", ["diff", "--name-only", `${base}...HEAD`], { quiet: true }).output;
    const working = run("git", ["diff", "--name-only", "HEAD"], { quiet: true }).output;
    const untracked = run("git", ["ls-files", "--others", "--exclude-standard"], { quiet: true }).output;

    return [...new Set(`${committed}\n${working}\n${untracked}`.split("\n").map((line) => line.trim()).filter(Boolean))];
};

/** 바뀐 파일이 닿는 패키지와 그것에 의존하는 패키지다. `turbo ls --affected` 는 기준 커밋을 받지 않아서 `query` 를 쓴다 */
const affectedPackages = (base) =>
{
    // 패키지 하나짜리 저장소는 항상 전부가 바뀐 것으로 본다
    if (RUNNER === "npm")
    {
        return new Set([...Object.keys(E2E_APPS), ...Object.keys(VERCEL_PROJECTS)]);
    }

    const { ok, output, stdout } = run("npx", ["turbo", "query", "affected", `--base=${base}`, "--packages"], { quiet: true });

    if (!ok)
    {
        throw new Error(`바뀐 패키지를 선택하지 못했습니다\n${output}`);
    }

    const items = JSON.parse(stdout).data.affectedPackages.items;

    return new Set(items.map((item) => item.name).filter((name) => name !== "//"));
};

/** `turbo run` 의 끝에 찍히는 요약에서 성공 수와 실패한 작업을 읽는다 */
const turboTask = (task, base, exclude = []) =>
{
    if (RUNNER === "npm")
    {
        const scripts = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")).scripts ?? {};

        // 없는 스크립트를 조용히 통과시키지 않는다. 그 칸을 쓰지 않으려면 --skip 으로 이유를 남긴다
        if (scripts[task] === undefined)
        {
            return { state: "fail", detail: `package.json 에 "${task}" 스크립트가 없음. 쓰지 않는 칸이면 --skip ${task}="이유" 으로 적는다` };
        }

        console.log(`\n── npm run ${task} ──`);

        return run("npm", ["run", task]).ok ? { state: "pass", detail: `npm run ${task} 통과` } : { state: "fail", detail: "위 출력을 봅니다" };
    }

    console.log(`\n── turbo ${task} ──`);
    const filters = exclude.map((name) => `--filter=!${name}`);
    const { ok, output } = run("npx", ["turbo", "run", task, "--affected", ...filters, "--continue", "--output-logs=errors-only"], {
        env: { TURBO_SCM_BASE: base, ...remoteCacheEnv() },
    });
    const total = output.match(/Tasks:\s+(\d+) successful, (\d+) total/);
    const failed = [...output.matchAll(/^\s*(?:Failed:)?\s+(\S+#\S+)\s*$/gm)].map((match) => match[1]).filter((name) => name.endsWith(`#${task}`));

    const excludedNote = exclude.length === 0 ? "" : ` · e2e 가 지은 ${exclude.join(", ")} 는 뺌`;

    if (total === null || total[2] === "0")
    {
        return ok
            ? { state: "pass", detail: `실행할 작업 없음(바뀐 패키지가 이 작업을 갖지 않음)${excludedNote}` }
            : { state: "fail", detail: "turbo 가 요약 없이 끝났습니다. 위 출력을 봅니다" };
    }

    const detail = `${total[1]}/${total[2]} 작업 통과${excludedNote}`;

    return ok
        ? { state: "pass", detail }
        : { state: "fail", detail: `${detail}. 실패: ${failed.join(", ") || "위 출력을 봅니다"}` };
};

/** turbo 원격 캐시를 붙이는 env 다. 켰을 때, 프록시가 진짜 토큰을 붙여 주는 클라우드 세션에서만 붙인다. 사람의 기계는 로컬 캐시가 이어지므로 건드리지 않는다 */
const remoteCacheEnv = () =>
{
    if (process.env.PR_CHECK_REMOTE_CACHE !== "1" || process.env.TURBO_TOKEN !== undefined || process.env.CCR_AGENT_PROXY_ENABLED !== "1")
    {
        return {};
    }

    return { TURBO_TOKEN: "proxy", TURBO_TEAMID: VERCEL_ORG, TURBO_API: "https://api.vercel.com" };
};

// ⚠ 남의 빨강은 △ 가 아니다. △ 는 규약 점검에서 「고치면 나은 것」이라, 두 표가 한 PR 본문에 서면 뜻이 섞인다
const STATE_MARK = { pass: "✓ 통과", fail: "✗ 실패", foreign: "⚑ 남의 빨강", skipped: "◌ 못 돌림" };

/** 표에 서는 칸의 차례다. build 는 e2e 뒤에 실행되지만 표에서는 앞에 둔다 */
const ORDER = ["typecheck", "lint", "test", "build", "e2e", "e2e 예외 목록", "녹화", "vercel build", "화면 문구", "아이콘", "리허설"];

const main = async () =>
{
    const startedAt = Date.now();
    const options = parseArgs(process.argv.slice(2));
    const checks = [];
    const record = async (name, check) =>
    {
        if (options.skip.has(name))
        {
            checks.push({ name, state: "skipped", detail: options.skip.get(name) });
            return;
        }

        const started = Date.now();
        const result = await check();
        const seconds = Math.round((Date.now() - started) / 1000);

        // 남의 빨강이라고 적은 칸도 실행한다. 초록이면 그대로 통과로 적어 낡은 이유가 표에 남지 않는다
        checks.push(result.state === "fail" && options.foreign.has(name)
            ? { name, seconds, state: "foreign", detail: `${result.detail}. ${options.foreign.get(name)}` }
            : { name, seconds, ...result });
    };

    const stack = stackSettings(config.stack);

    await ensureStack(stack);

    if (!(await stackAlive()))
    {
        console.error(`로컬 스택이 없습니다. ${config.stack?.startHint ?? "스택을 실행한 뒤"} 다시 실행합니다.`);
        process.exit(2);
    }

    for (const step of [syncMigrations, prepareDb])
    {
        const problem = await step(stack);

        if (problem !== null)
        {
            console.error(problem);
            process.exit(2);
        }
    }

    run("git", ["fetch", "--quiet", "origin", options.base.replace(/^origin\//, "")], { quiet: true });

    const files = changedFiles(options.base);
    const affected = affectedPackages(options.base);
    const fingerprint = codeFingerprint(options.base);
    const state = options.fresh ? emptyState(fingerprint) : readState(fingerprint);
    const resumed = Object.keys(state.e2e).length + Object.keys(state.vercel).length > 0;
    console.log(`기준 ${options.base} · 바뀐 파일 ${files.length}개 · 바뀐 패키지 ${affected.size}개${resumed ? " · 같은 코드의 앞선 실행을 이어 씀(--fresh 로 끔)" : ""}`);

    for (const task of ["typecheck", "lint", "test"])
    {
        await record(task, () => turboTask(task, options.base));
    }

    const e2ePlans = [];
    // e2e 를 실행한 앱은 Playwright 가 프로덕션 빌드를 세웠으므로 build 칸에서 빼 두 번 짓지 않는다. 그래서 build 칸은 e2e 뒤에 실행된다.
    // 스펙이 0개였거나 스택이 죽어 실행되지 못했거나 실패한 앱은 빼지 않는다
    const builtByE2e = [];

    await record("e2e", async () =>
    {
        const targets = Object.entries(E2E_APPS).filter(([name]) => affected.has(name));
        const tracked = run("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { quiet: true }).stdout.split("\n").filter(Boolean);
        const io = diskIo(repoRoot, tracked);
        const workspaces = readWorkspaces(repoRoot, tracked);
        // 시드와 마이그레이션은 같은 꼴(파일 → 읽는 앱)이라 한데 넘긴다
        const tableReaders = new Map([...await changedSeedReaders(stack, options.base, files), ...await changedMigrationReaders(stack, files)]);
        const results = [];
        let stackDown = false;

        for (const [name, app] of targets)
        {
            // select: false 인 앱은 스펙을 선택하지 않고 항상 전체를 실행한다(monorepo 가 아니거나 Next 앱 라우터가 아닐 때)
            const plan = app.select === false
                ? { mode: "full", specs: [{ file: "(전체)", why: "스펙 선택을 끈 앱" }], skipped: [], reason: "스펙 선택을 끈 앱이라 항상 전체를 돎" }
                : selectSpecs({ app: { name, dir: app.dir }, changed: files, workspaces, io, full: options.e2e === "full", tableReaders });
            const total = plan.specs.length + plan.skipped.length;
            const specs = plan.mode === "full" ? undefined : plan.specs.map((spec) => spec.file);
            // 같은 지문이라도 선택한 스펙이 다르면(--e2e full 과 affected) 앞선 결과를 쓰지 않는다
            const planKey = specs === undefined ? "full" : specs.join(",");
            const previous = state.e2e[name]?.planKey === planKey ? state.e2e[name] : undefined;
            const tail = app.select === false ? `(${plan.reason})` : `(전체 ${total}개 중${plan.mode === "full" ? " 전부" : ""}, ${plan.reason})`;

            if (app.select !== false)
            {
                e2ePlans.push({ name, ...plan, total });
            }

            if (plan.specs.length === 0)
            {
                results.push({ ok: true, summary: `${name}: 스펙 0/${total} · ${plan.reason}` });
                continue;
            }

            if (previous?.ok)
            {
                builtByE2e.push(name);
                results.push({ ok: true, summary: `${previous.summary} ${tail}. 같은 코드로 앞선 실행에서 통과해 다시 실행되지 않음` });
                continue;
            }

            if (stackDown || !(await stackAlive()))
            {
                stackDown = true;
                results.push({ ok: false, summary: `${name}: 실행하지 않음. ${STACK_DOWN}` });
                continue;
            }

            const onlyLastFailed = previous !== undefined && existsSync(lastRunCopy(name));
            const entry = e2ePlans.find((planned) => planned.name === name);

            // 보고서가 이 값으로 「다시 실행된 검사의 사진만 있다」를 알린다. 요약 문장을 다시 쪼개 읽지 않게 값으로 넣는다
            if (entry !== undefined)
            {
                entry.onlyLastFailed = onlyLastFailed;
            }

            await markDbDirty(stack);
            const result = await e2eApp(name, app, specs, onlyLastFailed);
            // 실패만 다시 실행된 앱은 앞선 실행의 숫자를 함께 적는다. 다시 실행된 몇 개만 적으면 그 앱이 몇 개만 실행되는 것처럼 읽힌다
            const before = onlyLastFailed ? ` (앞선 실행: ${previous.summary.replace(/^[^:]+: /, "")})` : "";
            const summary = `${result.summary}${before}`;

            stackDown = result.stackDown === true;

            // 실패한 앱은 빼지 않는다. Playwright 의 빌드가 깨져 실패했으면 build 칸이 그것을 제 칸에 빨강으로 적는다
            if (result.ok)
            {
                builtByE2e.push(name);
            }

            // 스택이 죽어 실패한 결과는 남기지 않는다. 남기면 다음 실행이 실패만 선택해 돌다가 죽기 전에 실행되지 못한 검사를 빠뜨린다
            if (stackDown)
            {
                delete state.e2e[name];
            }
            else
            {
                state.e2e[name] = { planKey, ok: result.ok, summary };
            }

            writeState(state);
            results.push({ ...result, summary: `${summary} ${tail}` });
        }

        if (Object.keys(E2E_APPS).length === 0)
        {
            return { state: "pass", detail: "이 저장소는 e2e 를 쓰지 않음(config.e2e.apps 가 비어 있음)" };
        }

        if (targets.length === 0)
        {
            return { state: "pass", detail: "e2e 가 있는 앱이 바뀌지 않음" };
        }

        return {
            state: results.every((result) => result.ok) ? "pass" : "fail",
            detail: results.map((result) => result.summary).join(" / "),
        };
    });

    await record("build", () => turboTask("build", options.base, builtByE2e));

    await record("vercel build", () =>
    {
        // Vercel 은 ignoreCommand 가 256자를 넘으면 빌드 전에 배포를 실패로 적는다. `vercel build` 는 그것을 확인하지 않고,
        // 컨테이너인 pdf-converter 는 로컬에서 빌드하지 않으므로 여기서 모든 앱의 vercel.json 을 직접 확인한다
        if (config.vercel == null)
        {
            return { state: "pass", detail: "이 저장소는 Vercel 을 쓰지 않음(config.vercel 이 없음)" };
        }

        const appsDir = config.vercel.appsDir ?? "apps";
        const tooLong = (existsSync(join(repoRoot, appsDir)) ? readdirSync(join(repoRoot, appsDir)) : [])
            .map((app) => join(appsDir, app, "vercel.json"))
            .filter((path) => existsSync(join(repoRoot, path)))
            .filter((path) => (JSON.parse(readFileSync(join(repoRoot, path), "utf8")).ignoreCommand ?? "").length > 256);

        if (tooLong.length > 0)
        {
            return { state: "fail", detail: `ignoreCommand 가 256자를 넘음: ${tooLong.join(", ")}` };
        }

        const targets = Object.entries(VERCEL_PROJECTS).filter(([name]) => affected.has(name));
        const reused = targets.filter(([name]) => state.vercel[name] === true).map(([name]) => name);
        const failures = targets
            .filter(([name]) => !reused.includes(name))
            .map(([name, project]) =>
            {
                const failure = vercelBuild(name, project);

                state.vercel[name] = failure === null;
                writeState(state);

                return failure;
            })
            .filter((failure) => failure !== null);
        const reuseNote = reused.length === 0 ? "" : ` · ${reused.join(", ")} 는 같은 코드로 앞선 실행에서 통과해 다시 짓지 않음`;
        const nodeMajor = Number(process.versions.node.split(".")[0]);
        const nodeNote = nodeMajor === VERCEL_NODE_MAJOR ? "" : ` (로컬 Node ${nodeMajor}, Vercel ${VERCEL_NODE_MAJOR})`;
        const containers = (config.vercel.containerPackages ?? []).filter((name) => affected.has(name));
        const container = containers.length > 0 ? ` · ${containers.join(", ")} 는 컨테이너라 로컬에서 재현하지 않음` : "";

        if (targets.length === 0)
        {
            return { state: "pass", detail: `배포되는 앱이 바뀌지 않음${container}` };
        }

        return failures.length === 0
            ? { state: "pass", detail: `${targets.map(([name]) => name).join(", ")} 통과${nodeNote}${container}${reuseNote}` }
            : { state: "fail", detail: `${failures.join(" / ")}${nodeNote}${container}${reuseNote}` };
    });

    await record("e2e 예외 목록", () => e2eBudgetScan(options.base));
    await record("녹화", () => tapeScan());
    await record("화면 문구", () => copyScan(files));
    await record("아이콘", () => iconScan(options.base, files));
    await record("리허설", () => rehearsalCheck(options.base, files));

    // 어느 칸이 시간을 먹는지 보이려고 칸마다 걸린 시간을 적는다
    const clock = (seconds) => (seconds === undefined ? "-" : seconds < 60 ? `${seconds}초` : `${Math.floor(seconds / 60)}분 ${seconds % 60}초`);
    const totalSeconds = Math.round((Date.now() - startedAt) / 1000);
    const table = [
        "| 칸 | 결과 | 시간 | 내용 |",
        "|---|---|---|---|",
        ...[...checks].sort((a, b) => ORDER.indexOf(a.name) - ORDER.indexOf(b.name)).map((check) => `| ${check.name} | ${STATE_MARK[check.state]} | ${clock(check.seconds)} | ${check.detail} |`),
        `| 합계 | | ${clock(totalSeconds)} | |`,
    ].join("\n");

    // 어느 스펙이 왜 실행됐는지와 건너뛴 스펙이다. 앱 하나가 접힌 목록 하나다
    const planText = e2ePlans.map((plan) =>
    {
        const short = (file) => file.split("/").pop().replace(/\.spec\.[jt]sx?$/, "");
        const lines = plan.specs.map((spec) => `- ${short(spec.file)}: ${spec.why}`);
        const skipped = plan.skipped.length === 0 ? "" : `\n- 건너뜀 ${plan.skipped.length}: ${plan.skipped.map(short).join(", ")}`;

        return `<details><summary>e2e ${plan.name}: ${plan.specs.length}/${plan.total} 스펙 · ${plan.reason}</summary>\n\n${lines.join("\n")}${skipped}\n\n</details>`;
    }).join("\n\n");
    const reports = checks.filter((check) => check.report).map((check) => `<details><summary>${check.name}</summary>\n\n${check.report}\n\n</details>`);
    const markdown = `${[table, planText, ...reports].filter((text) => text !== "").join("\n\n")}\n`;

    mkdirSync(join(repoRoot, ".pr-check"), { recursive: true });
    writeFileSync(join(repoRoot, ".pr-check/result.md"), markdown);
    writeFileSync(join(repoRoot, ".pr-check/result.json"), `${JSON.stringify({ base: options.base, fingerprint, finishedAt: new Date().toISOString(), changedFiles: files.length, checks, e2e: e2ePlans }, null, 4)}\n`);
    writeReport(fingerprint);

    console.log(`\n${markdown}\n표는 .pr-check/result.md 에, 한 장 보고서는 .pr-check/report.html 에 남겼습니다. 리뷰어의 보고는 npm run pr:review -- record 로 더해 주세요.`);
    process.exit(checks.some((check) => check.state === "fail") ? 1 : 0);
};

main().catch((error) =>
{
    console.error(error);
    process.exit(2);
});
