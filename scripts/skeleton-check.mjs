/**
 * 바뀐 화면의 기다리는 얼굴이 채운 화면과 같은 프레임인지 측정한다. 규약 점검의 `convention-reviewer` 가 화면이 바뀌었을 때 호출한다.
 *
 *   node scripts/skeleton-check.mjs                       기준(`pr-check.config.mjs` 의 baseBranch)과 비교해 바뀐 화면을 앱마다 선택한다
 *   node scripts/skeleton-check.mjs --app web --path /notes/123 --path "/notes/123?tab=history"
 *                                                         선택한 주소만 측정한다. 탭처럼 주소 글자가 다른 상태는 이렇게 넘긴다
 *
 * 하는 일은 넷이다.
 *
 *   1. 로컬 DB 앞에 응답을 늦추는 TCP 중계를 세운다. 조회가 늦어야 Suspense 의 fallback 이 화면에 선다.
 *   2. 앱을 그 중계에 붙여 `next start` 로 실행한다. env 는 그 앱의 `playwright.config.ts` 가 e2e 에 주는 값을 그대로 쓴다.
 *   3. 바뀐 화면을 연다. 로딩 중(`main [aria-busy]`)에 카드 · 표 · 빈 화면의 위치를 측정하고, 다 채운 뒤에 한 번 더 측정한다.
 *   4. 같은 칸(가로 위치가 비슷한 것)의 k 번째 상자끼리 위쪽 가장자리와 폭을 비교한다. 4px 넘게 어긋나면 알린다.
 *
 * 앱 · 계정 · DB 포트는 `pr-check.config.mjs` 의 `skeleton` 과 `stack` 에서 읽는다. `skeleton` 이 null 이면 측정할 것이 없다고 알리고 끝난다.
 *
 * ⚠ **CLS 로는 잡지 못한다.** Suspense 의 fallback 이 내용으로 바뀌는 것은 layout-shift 항목을 남기지 않아 어긋난 화면도 0 이
 *    나온다. 그래서 상자의 위치를 직접 비교한다.
 * ⚠ **앱 코드에 지연을 심지 않는다.** 늦추는 일은 DB 앞의 중계가 맡아서, 배포되는 코드에 검사용 분기가 생기지 않는다.
 * ⚠ **`pr:check` 에는 넣지 않았다.** 화면 하나에 몇 초가 들고, 보는 눈이 필요한 판정이다.
 * ⚠ **스택이 실행 중이어야 한다.** `pr:check` 를 실행한 뒤라면 스택과 앱의 빌드가 이미 있다. 빌드가 없으면 여기서 짓는다.
 */

import { spawnSync } from "node:child_process";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

import { diskIo, readWorkspaces, reachableFrom } from "./e2e-select.mjs";
import config from "./pr-check.config.mjs";
import { chromiumPath, portOpen, startApp, startDelayProxy } from "./skeleton-check-server.mjs";

const repoRoot = join(fileURLToPath(import.meta.url), "..", "..");

/** 앱마다 들어오는 계정. e2e 가 쓰는 시드 계정과 같다 */
const APPS = config.skeleton?.apps ?? {};

const DB_PORT = config.stack?.ports?.[0] ?? 54402;
/** 어긋남으로 셀 차이(px). 테두리 하나 · 반올림의 흔들림은 넘긴다 */
const TOLERANCE = 4;
/** 바뀐 화면이 이보다 많으면 앞의 것만 측정한다. 앱 전체에 닿는 변경이면 화면 전부가 선택하기에 들어온다 */
const MAX_PAGES = 20;
/** 측정하는 상자. 카드 안의 카드는 빼고 바깥 것만 센다 */
const BOXES = "[data-slot=card],[data-slot=section-card],[data-slot=stat-card-skeleton],table,[data-slot=empty]";

const parseArgs = (argv) =>
{
    const options = { base: config.baseBranch ?? "origin/main", app: undefined, paths: [], delay: 1200 };

    for (let index = 0; index < argv.length; index += 1)
    {
        const arg = argv[index];
        const value = argv[index + 1];

        if (arg === "--base") { options.base = value; index += 1; }
        else if (arg === "--app") { options.app = value; index += 1; }
        else if (arg === "--path") { options.paths.push(value); index += 1; }
        else if (arg === "--delay") { options.delay = Number(value); index += 1; }
        else
        {
            throw new Error(`모르는 인자입니다: ${arg}`);
        }
    }

    if (options.paths.length > 0 && options.app === undefined)
    {
        throw new Error("--path 는 --app 과 함께 넘깁니다");
    }

    return options;
};

const git = (args) => spawnSync("git", args, { cwd: repoRoot, encoding: "utf8" }).stdout ?? "";

const changedFiles = (base) =>
    [...new Set([
        ...git(["diff", "--name-only", `${base}...HEAD`]).split("\n"),
        ...git(["diff", "--name-only", "HEAD"]).split("\n"),
        ...git(["ls-files", "--others", "--exclude-standard"]).split("\n"),
    ].map((line) => line.trim()).filter(Boolean))];

/** `src/app/(app)/notes/[noteId]/page.tsx` → `/notes/[noteId]`. 그룹 `(x)` 는 주소에 없다 */
const patternOf = (appRoot, page) =>
{
    const segments = posix.dirname(page.slice(`${appRoot}/`.length)).split("/").filter((s) => s !== "." && !/^\(.*\)$/.test(s));

    return segments.some((s) => s.startsWith("@") || s.startsWith("_")) ? null : `/${segments.join("/")}`;
};

/**
 * 바뀐 파일이 닿는 화면의 주소 꼴. 화면(page)이나 그 화면 위의 `loading` · `layout` 에서 import 로 닿으면 바뀐 화면이다.
 * 루트 레이아웃처럼 모든 화면에 닿는 파일이 바뀌면 화면 전부가 들어오고, 그때는 앞의 `MAX_PAGES` 개만 측정한다
 */
const changedPatterns = (app, changed, io, workspaces) =>
{
    const srcRoot = `${app.dir}/src`;
    const appRoot = `${srcRoot}/app`;
    const graph = { srcRoot, workspaces };
    const files = io.list(appRoot);
    const pages = files.filter((file) => /\/page\.(tsx?|jsx?)$/.test(file));
    const frames = files.filter((file) => /\/(loading|layout)\.(tsx?|jsx?)$/.test(file));
    const reach = new Map([...pages, ...frames].map((file) => [file, reachableFrom(io, file, graph)]));
    const touched = (file) => changed.some((path) => reach.get(file)?.has(path));
    const patterns = new Set();

    for (const page of pages)
    {
        const dir = posix.dirname(page);
        const above = frames.filter((frame) => dir === posix.dirname(frame) || dir.startsWith(`${posix.dirname(frame)}/`));

        if (touched(page) || above.some(touched))
        {
            const pattern = patternOf(appRoot, page);

            if (pattern !== null && !pattern.startsWith("/mockup") && pattern !== "/login")
            {
                patterns.add(pattern);
            }
        }
    }

    return [...patterns].sort();
};

/** 첫 화면 안의 상자 위치 */
const snap = (page) => page.evaluate((selector) =>
{
    const main = document.querySelector("main") ?? document.body;
    const all = [...main.querySelectorAll(selector)].filter((el) => !el.parentElement?.closest(selector));

    return all
        .map((el) =>
        {
            const r = el.getBoundingClientRect();
            const title = el.querySelector("[data-slot=card-title]")?.textContent?.trim().slice(0, 20);

            return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), t: title || el.tagName.toLowerCase() };
        })
        .filter((box) => box.y < window.innerHeight && box.w > 0);
}, BOXES);

/** 같은 칸(x 가 40px 안)의 k 번째 상자끼리 비교한다 */
const compare = (pending, done) =>
{
    const columns = (list) =>
    {
        const map = new Map();

        for (const box of [...list].sort((a, b) => a.y - b.y))
        {
            const key = Math.round(box.x / 40);

            map.set(key, [...(map.get(key) ?? []), box]);
        }

        return map;
    };
    const before = columns(pending);
    const after = columns(done);
    const diffs = [];

    for (const [key, list] of after)
    {
        const was = before.get(key) ?? [];

        list.forEach((box, index) =>
        {
            const old = was[index];

            if (old === undefined)
            {
                diffs.push(`「${box.t}」 로딩 때 없던 상자가 y ${box.y} 에 생김`);
            }
            else if (Math.abs(old.y - box.y) > TOLERANCE || Math.abs(old.w - box.w) > TOLERANCE)
            {
                diffs.push(`「${box.t}」 위 ${old.y}→${box.y}, 폭 ${old.w}→${box.w}`);
            }
        });

        was.slice(list.length).forEach((old) => diffs.push(`로딩 때의 「${old.t}」(y ${old.y})가 채운 뒤에 없음`));
    }

    return diffs;
};

/** `/notes/[noteId]` 처럼 동적 마디가 있으면 그 앞의 정적 주소를 열어 꼴에 맞는 첫 링크를 선택한다 */
const resolvePattern = async (context, base, pattern, fixed) =>
{
    if (!pattern.includes("["))
    {
        return pattern;
    }

    const parent = pattern.slice(0, pattern.indexOf("/[")) || "/";
    const shape = new RegExp(`^${pattern.replace(/\[\[?\.{0,3}[^\]]+\]\]?/g, "[^/?#]+")}(?:[?#]|$)`);
    const page = await context.newPage();

    try
    {
        await page.goto(`${base}${parent}`, { waitUntil: "commit" });

        // 목록은 조회가 늦어 한참 뒤에 선다. 꼴에 맞는 링크가 나타날 때까지 기다린다
        // `/notes/new` 처럼 꼴에 맞는 정적 화면은 뺀다
        const found = await page.waitForFunction(
            ({ source, skip }) => [...document.querySelectorAll("a[href]")]
                .map((link) => link.getAttribute("href") ?? "")
                .find((href) => new RegExp(source).test(href) && !skip.includes(href.split(/[?#]/)[0])),
            { source: shape.source, skip: fixed },
            { timeout: 60_000 },
        ).catch(() => null);

        return found === null ? null : await found.jsonValue();
    }
    finally
    {
        await page.close();
    }
};

/** 그 앱의 동적 마디가 없는 화면 주소. 동적 주소를 선택할 때 같은 꼴의 정적 화면을 빼려고 쓴다 */
const fixedPatternsOf = (app) =>
{
    const appRoot = `${app.dir}/src/app`;
    const pages = git(["ls-files", appRoot]).split("\n").filter((file) => /\/page\.(tsx?|jsx?)$/.test(file));

    return pages.map((page) => patternOf(appRoot, page)).filter((pattern) => pattern !== null && !pattern.includes("["));
};

const measureApp = async (key, app, paths, delay) =>
{
    const { chromium } = await import(join(repoRoot, "node_modules", "playwright", "index.mjs"));
    const proxy = await startDelayProxy(DB_PORT, delay);
    const server = await startApp(repoRoot, app, DB_PORT, proxy.port);
    const browser = await chromium.launch({ executablePath: chromiumPath() });
    const rows = [];

    try
    {
        const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
        const login = await context.newPage();

        // ⚠ 갓 실행한 서버의 첫 요청은 시드와 DB 준비가 늦춘 DB 를 지나 수십 초가 걸린다(지연 1200ms 면 30초를 넘는다). 첫 페이지만 넉넉히 기다린다
        await login.goto(`${server.base}/login`, { timeout: 180_000 });
        await login.getByLabel("이메일").fill(app.email);
        await login.getByLabel("비밀번호").fill(app.password);
        await login.getByRole("button", { name: "로그인", exact: true }).click();
        await login.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
        await login.close();

        for (const wanted of paths)
        {
            const path = await resolvePattern(context, server.base, wanted, fixedPatternsOf(app));

            if (path === null)
            {
                rows.push({ app: key, path: wanted, state: "못 엶", note: "꼴에 맞는 링크를 찾지 못함. `--path` 로 주소를 넘깁니다" });
                continue;
            }

            const page = await context.newPage();
            let pending = null;

            await page.goto(`${server.base}${path}`, { waitUntil: "commit" });

            try
            {
                await page.waitForSelector("main [aria-busy]", { timeout: 8_000 });
                await page.waitForTimeout(300);
                pending = await snap(page);
            }
            catch
            {
                // 로딩을 보이지 않고 바로 선 화면이다. 기다리는 얼굴이 없거나 조회를 기다리지 않는 화면이다
            }

            await page.waitForFunction(() => !document.querySelector("main [aria-busy]"), null, { timeout: 60_000 }).catch(() => undefined);
            await page.waitForTimeout(800);

            const done = await snap(page);

            await page.close();

            if (pending === null)
            {
                rows.push({ app: key, path, state: "로딩 없음", note: "기다리는 얼굴이 서지 않았음(`aria-busy` 없음)" });
                continue;
            }

            const diffs = compare(pending, done);

            rows.push({ app: key, path, state: diffs.length === 0 ? "맞음" : "어긋남", note: diffs.join(" · ") || `상자 ${done.length}개` });
        }
    }
    finally
    {
        await browser.close();
        server.stop();
        proxy.close();
    }

    return rows;
};

const main = async () =>
{
    const options = parseArgs(process.argv.slice(2));

    if (Object.keys(APPS).length === 0)
    {
        console.log("pr-check.config.mjs 에 skeleton.apps 가 없어 측정할 것이 없습니다.");
        return;
    }

    if (!(await portOpen(DB_PORT)))
    {
        console.error(`로컬 DB(${DB_PORT})가 실행 중이 아닙니다. supabase start 로 스택을 올린 뒤 다시 호출합니다.`);
        process.exit(2);
    }

    let targets;

    if (options.paths.length > 0)
    {
        const app = APPS[options.app];

        if (app === undefined)
        {
            throw new Error(`모르는 앱입니다: ${options.app}`);
        }

        targets = [[options.app, app, options.paths]];
    }
    else
    {
        const tracked = git(["ls-files", "--cached", "--others", "--exclude-standard"]).split("\n").filter(Boolean);
        const io = diskIo(repoRoot, tracked);
        const workspaces = readWorkspaces(repoRoot, tracked);
        const changed = changedFiles(options.base);

        targets = Object.entries(APPS)
            .filter(([key]) => options.app === undefined || key === options.app)
            .map(([key, app]) => [key, app, changedPatterns(app, changed, io, workspaces)])
            .filter(([, , paths]) => paths.length > 0);
    }

    if (targets.length === 0)
    {
        console.log("바뀐 화면이 없어 측정할 것이 없습니다.");
        return;
    }

    const rows = [];

    for (const [key, app, paths] of targets)
    {
        if (paths.length > MAX_PAGES)
        {
            console.log(`${app.name}: 바뀐 화면 ${paths.length}개 가운데 앞의 ${MAX_PAGES}개만 측정합니다`);
        }

        console.log(`${app.name}: ${paths.slice(0, MAX_PAGES).join(", ")}`);
        rows.push(...await measureApp(key, app, paths.slice(0, MAX_PAGES), options.delay));
    }

    console.log("\n| 앱 | 주소 | 결과 | 내용 |\n|---|---|---|---|");

    for (const row of rows)
    {
        console.log(`| ${row.app} | \`${row.path}\` | ${row.state === "맞음" ? "✓ 맞음" : row.state === "어긋남" ? "✗ 어긋남" : `△ ${row.state}`} | ${row.note} |`);
    }

    process.exit(rows.some((row) => row.state === "어긋남") ? 1 : 0);
};

await main();
