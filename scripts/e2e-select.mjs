/**
 * `pr:check` 의 e2e 칸이 앱 안에서 어느 스펙을 실행할지 선택하는 순수 규칙이다. 디스크는 `io` 로 받아서
 * `e2e-select.test.mjs` 가 파일 표만으로 규칙을 테스트한다.
 *
 * 선택하는 방법은 세 단계다.
 *
 *   1. 바뀐 파일을 구분한다. 앱 전체에 닿는 것(앱 설정 · 레이아웃과 그것이 호출하는 파일, 그리고 패키지에서 화면까지
 *      따라갈 수 없는 파일)이 하나라도 있으면 앱의 스펙을 모두 실행한다. 시드와 마이그레이션은 그 변경이 닿는 표를
 *      이 앱이 읽을 때만 앱 전체에 닿는다(`tableReaders`).
 *   2. 나머지 소스는 import 를 거슬러 올라 어느 화면(page · route)이 호출하는지 찾는다. 그 화면의 주소가 「바뀐 주소」다.
 *      앱이 쓰는 패키지의 파일도 같다. `<스코프>/<패키지>/<입구>`(워크스페이스 이름) 를 그 패키지의 `exports` 로 풀어 앱의 파일과 한 그래프로 잇는다.
 *   3. 스펙이 닿는 주소를 모은다. 스펙과 스펙이 호출하는 도우미에 적힌 `"/주소"` 글자와, 그 주소의 화면 소스에 적힌
 *      `"/다른주소"`(링크 · redirect · fetch)를 따라 간다. 바뀐 주소와 겹치는 스펙만 실행한다.
 *
 * ⚠ **모르면 실행한다.** 닿는 주소를 하나도 못 찾은 스펙은 화면을 알 수 없는 스펙이라 바뀐 주소가 있을 때마다 실행된다.
 *    한 번도 틀릴 수 없는 판정이 아니다. 주소 글자를 거치지 않고 화면을 오가는 스펙(`click` 만으로 다른 화면에 들어가는
 *    경우)은 놓칠 수 있으므로, 통합 브랜치를 릴리스 브랜치에 올리기 전에는 `pr:check -- --e2e full` 로 한 번 전체를 실행한다.
 * ⚠ **import 를 글자로 읽는다.** `import(`./${이름}`)` 처럼 계산한 경로는 따라가지 못한다. 그런 파일을 고치면 어느 화면도
 *    호출하지 않는 파일로 보여 실행되지 않는다.
 * ⚠ **패키지 파일은 입구에서 닿아야 따라간다.** 패키지의 `exports` 어느 입구에서도 import 로 닿지 않는 파일(스크립트 · 설정 ·
 *    `package.json` · 삭제한 파일)은 앱이 어떻게 쓰는지 알 수 없어 앱 전체를 실행한다. 입구에서는 닿는데 앱의 어느 파일도 그 입구를
 *    호출하지 않으면 그 앱은 그 파일을 쓰지 않는 것이라 실행되지 않는다. 패키지 하나를 고쳤다고 그 패키지를 쓰는 앱의 스펙을 모두
 *    실행하던 것을(2026-10-16 까지) 이렇게 좁혔다. 블록 하나를 수정한 PR 이 네 앱의 e2e 전체를 실행하던 경우다.
 * ⚠ **Tailwind 의 `@source` 는 따라가지 않는다.** 패키지의 컴포넌트에 클래스를 더하면 앱의 CSS 에도 그 유틸리티가 생기지만,
 *    그 클래스를 쓰는 것은 그 컴포넌트뿐이고 그 컴포넌트는 import 로 따라간다.
 */

import { posix } from "node:path";

import { CODE, dependencySet, exportEntries, reachableFrom } from "./e2e-select/graph.mjs";

// 그래프는 `e2e-select/graph.mjs` 에 있다. 호출하는 쪽(`pr-check.mjs` · `skeleton-check.mjs`)은 이 파일 하나만 안다
export { diskIo, readWorkspaces, reachableFrom } from "./e2e-select/graph.mjs";

/** 앱 전체에 닿는 설정과 환경이다 */
const APP_WIDE = /^(next\.config|playwright\.config|tsconfig|package\.json|vercel\.json|postcss\.config|middleware|proxy|instrumentation|turbo\.json|components\.json)/;
/** e2e 가 읽지 않는 파일이다 */
const IGNORED = /(\.test\.[jt]sx?$|\.md$|^test\/|vitest\.config|^CLAUDE\.md$)/;
const SHELL_FILES = /^(layout|template|error|global-error|not-found|loading|default)\.(tsx?|jsx?)$/;
const ENTRY_FILES = /^(page|route)\.(tsx?|jsx?)$/;
/** `"/주소"` 꼴의 글자와 정규식 속의 `\/주소` 다 */
const URL_STRING = /["'`](\/[A-Za-z0-9_\-/]*)/g;
const URL_REGEX = /\\\/([A-Za-z][\w-]*)/g;

/** 이만큼 넘는 화면이 호출하는 파일은 링크를 읽지 않는다. 주소 표(`paths.ts`)는 보통 화면 넷 이상이 호출하고, 한 화면의 하위 컴포넌트는 그보다 적게 호출된다 */
const ROUTE_TABLE_FAN_IN = 3;

const literalsOf = (text) =>
{
    const found = new Set();

    for (const match of text.matchAll(URL_STRING))
    {
        found.add(match[1].length > 1 ? match[1].replace(/\/+$/, "") : "/");
    }

    for (const match of text.matchAll(URL_REGEX))
    {
        found.add(`/${match[1]}`);
    }

    return found;
};

/** 두 주소가 한쪽이 다른 쪽의 앞 마디이면 겹친다. 루트 `/` 는 `/` 자신과만 겹친다 */
const overlaps = (a, b) =>
{
    if (a === "/" || b === "/")
    {
        return a === b;
    }

    return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
};

/** `src/app/(app)/companies/[id]/page.tsx` → `/companies`. 그룹 `(x)` 와 비공개 `_x` 는 주소에 없고 동적 마디부터는 자른다 */
const routeOf = (appRoot, file) =>
{
    const segments = posix.dirname(file.slice(`${appRoot}/`.length)).split("/").filter((s) => s !== "." && !/^\(.*\)$/.test(s));
    const fixed = [];

    for (const segment of segments)
    {
        if (segment.startsWith("[") || segment.startsWith("@") || segment.startsWith("_"))
        {
            break;
        }

        fixed.push(segment);
    }

    return fixed.length === 0 ? "/" : `/${fixed.join("/")}`;
};

/** 이 파일이 앱 전체에 닿는 껍데기인가. 루트와 그룹 레벨의 레이아웃 계열이다(정적 마디가 없는 경우) */
const isShellEntry = (appRoot, file) =>
{
    const name = posix.basename(file);
    const dir = posix.dirname(file).slice(`${appRoot}/`.length);
    const staticSegments = dir.split("/").filter((s) => s !== "." && s !== "" && !/^\(.*\)$/.test(s));

    return SHELL_FILES.test(name) && staticSegments.length === 0;
};

/**
 * `tableReaders` 는 바뀐 시드 · 마이그레이션 파일 → 그 변경을 읽는 앱(`seed-reach.mjs` · `migration-reach.mjs`)이다. 그 표를 읽는
 * 앱에만 닿으므로 읽지 않는 앱에서는 그 파일을 세지 않는다. 표에 없는 파일과 설정은 지금처럼 앱 전체를 실행한다
 */
export const selectSpecs = ({ app, changed, workspaces, io, full = false, tableReaders = new Map() }) =>
{
    const srcRoot = `${app.dir}/src`;
    const appRoot = `${srcRoot}/app`;
    const e2eRoot = `${app.dir}/e2e`;
    const e2eFiles = io.list(e2eRoot);
    const allSpecs = e2eFiles.filter((file) => /\.spec\.[jt]sx?$/.test(file)).sort();
    const everything = (reason) => ({
        mode: "full",
        reason,
        specs: allSpecs.map((file) => ({ file, why: reason })),
        skipped: [],
    });

    if (full)
    {
        return everything("--e2e full");
    }

    // 1. 앱 전체에 닿는 변경
    const graph = { srcRoot, workspaces };
    const depNames = [...dependencySet(workspaces, app.name)];
    const deps = depNames.map((name) => workspaces[name].dir);
    const inApp = (file) => file.startsWith(`${app.dir}/`);
    /** 화면까지 따라갈 패키지 파일이다. 입구에서 닿는지는 2단계에서 확인한다 */
    const packageFiles = [];

    for (const file of changed)
    {
        const reach = tableReaders.get(file);

        if (reach !== undefined)
        {
            if (reach.unknown !== undefined)
            {
                return everything(`${file} 가 바뀜(${reach.unknown})`);
            }

            if (reach.apps.has(app.name))
            {
                return everything(`${file} 가 바뀜(이 앱이 읽는 ${reach.tables.join(", ")} 에 닿음)`);
            }

            continue;
        }

        if (/^supabase\/(migrations|seeds|seed\.sql|config\.toml)/.test(file) || file === "supabase/seed.sql")
        {
            return everything(`${file} 가 바뀜(스키마와 시드는 앱 전체에 닿음)`);
        }

        const owner = deps.find((dir) => file.startsWith(`${dir}/`));

        if (owner !== undefined && !IGNORED.test(file.slice(owner.length + 1)))
        {
            if (!io.exists(file))
            {
                return everything(`${file} 가 삭제되거나 이름이 바뀜(${owner} 는 이 앱이 쓰는 패키지)`);
            }

            packageFiles.push(file);
            continue;
        }

        if (!file.includes("/") && !file.endsWith(".md"))
        {
            return everything(`${file} 가 바뀜(저장소 뿌리의 설정)`);
        }

        if (inApp(file))
        {
            const rel = file.slice(app.dir.length + 1);

            if (IGNORED.test(rel) || rel.startsWith("e2e/"))
            {
                continue;
            }

            if (!rel.includes("/") && APP_WIDE.test(rel))
            {
                return everything(`${file} 가 바뀜(앱 설정)`);
            }

            if (!rel.startsWith("src/"))
            {
                return everything(`${file} 가 바뀜(src 밖의 앱 파일)`);
            }
        }
    }

    // 2. 소스에서 화면까지
    const srcFiles = io.list(srcRoot).filter((file) => CODE.test(file));
    const entries = srcFiles.filter((file) => file.startsWith(`${appRoot}/`) && ENTRY_FILES.test(posix.basename(file)));
    const shellEntries = srcFiles.filter((file) =>
        (file.startsWith(`${appRoot}/`) && isShellEntry(appRoot, file))
        || (/^(middleware|proxy|instrumentation)(\.|-)/.test(posix.basename(file)) && posix.dirname(file) === srcRoot));
    const entryReach = new Map(entries.map((entry) => [entry, reachableFrom(io, entry, graph)]));
    const shellReach = new Set(shellEntries.flatMap((entry) => [...reachableFrom(io, entry, graph)]));
    const affectedRoutes = new Map();

    if (packageFiles.length > 0)
    {
        const owned = depNames.map((name) => workspaces[name]);
        const exported = new Set(owned.flatMap((workspace) => exportEntries(io, workspace)).flatMap((entry) => [...reachableFrom(io, entry, graph)]));
        const unreachable = packageFiles.find((file) => !exported.has(file));

        if (unreachable !== undefined)
        {
            return everything(`${unreachable} 가 바뀜(패키지의 입구에서 닿지 않아 앱이 어떻게 쓰는지 모름)`);
        }
    }

    const label = (file) => (file.startsWith(`${srcRoot}/`) ? file.slice(srcRoot.length + 1) : file);

    for (const file of packageFiles)
    {
        if (shellReach.has(file))
        {
            return everything(`${file} 가 바뀜(레이아웃이 호출하는 패키지 파일)`);
        }

        for (const [entry, reach] of entryReach)
        {
            const route = routeOf(appRoot, entry);

            if (reach.has(file) && !affectedRoutes.has(route))
            {
                affectedRoutes.set(route, label(file));
            }
        }
    }

    for (const file of changed.filter((path) => inApp(path) && path.startsWith(`${srcRoot}/`) && !IGNORED.test(path.slice(app.dir.length + 1))))
    {
        // 삭제했거나 이름이 바뀐 파일은 누가 호출했는지 지금의 소스로는 알 수 없다
        if (!io.exists(file))
        {
            return everything(`${file} 가 삭제되거나 이름이 바뀜`);
        }

        if (shellReach.has(file))
        {
            return everything(`${file} 가 바뀜(레이아웃이 호출하는 파일)`);
        }

        let reached = false;

        for (const [entry, reach] of entryReach)
        {
            if (reach.has(file))
            {
                reached = true;
                const route = routeOf(appRoot, entry);

                if (!affectedRoutes.has(route))
                {
                    affectedRoutes.set(route, file.slice(srcRoot.length + 1));
                }
            }
        }

        // 화면이 아닌 곳에 있는 파일(app 폴더의 아이콘 · manifest 같은 것)은 어느 화면이 호출하는지 알 수 없다
        if (!reached && file.startsWith(`${appRoot}/`) && !CODE.test(file))
        {
            return everything(`${file} 가 바뀜(app 폴더의 정적 파일)`);
        }
    }

    // 3. 스펙이 닿는 주소
    const helpers = e2eFiles.filter((file) => !/\.spec\.[jt]sx?$/.test(file) && CODE.test(file));
    const textWithHelpers = (spec) =>
    {
        const files = reachableFrom(io, spec, graph);

        return [...files].filter((file) => file.startsWith(`${e2eRoot}/`) || file === spec).map((file) => io.read(file) ?? "").join("\n");
    };
    // 주소를 모아 둔 표(`paths.ts` 같은 것)는 화면 여럿이 호출하면서 모든 주소를 적어 둔다. 그런 파일의 글자는 특정 화면의 링크가 아니다
    const fanIn = new Map();

    for (const reach of entryReach.values())
    {
        for (const file of reach)
        {
            fanIn.set(file, (fanIn.get(file) ?? 0) + 1);
        }
    }

    const routeLiterals = new Map();

    for (const [entry, reach] of entryReach)
    {
        const route = routeOf(appRoot, entry);
        const found = routeLiterals.get(route) ?? new Set();

        for (const file of reach)
        {
            // 껍데기가 호출하는 파일의 링크(메뉴 같은 것)는 모든 화면이 갖고 있어서 세면 모든 스펙이 모든 화면에 닿는다
            // 화면 폴더 밖의 파일(usecase · 공용 컴포넌트)은 링크를 읽지 않는다. 읽으면 한 화면의 스펙이 그 화면이 데이터로만 아는 화면까지 덮는다
            if (shellReach.has(file) || !file.startsWith(`${posix.dirname(entry)}/`) || fanIn.get(file) > ROUTE_TABLE_FAN_IN)
            {
                continue;
            }

            // `revalidatePath("/billing")` 는 캐시를 비울 뿐 그 화면으로 보내지 않는다
            for (const literal of literalsOf((io.read(file) ?? "").replace(/revalidatePath\([^)]*\)/g, "")))
            {
                found.add(literal);
            }
        }

        routeLiterals.set(route, found);
    }

    /** 스펙이 직접 적은 주소와, 그 주소의 화면이 소스에 적은 주소(링크 · redirect · fetch)다. 한 걸음만 따라간다. 더 따라가면 메뉴 같은 공용 링크로 모든 화면이 이어진다 */
    const coverage = (own) =>
    {
        const covered = new Set(own);

        for (const [route, literals] of routeLiterals)
        {
            if ([...own].some((literal) => overlaps(literal, route)))
            {
                for (const literal of literals)
                {
                    covered.add(literal);
                }
            }
        }

        return covered;
    };

    const changedE2e = changed.filter((file) => file.startsWith(`${e2eRoot}/`));
    const changedSpecs = new Set(changedE2e.filter((file) => allSpecs.includes(file)));

    for (const spec of allSpecs)
    {
        const reach = reachableFrom(io, spec, graph);

        if (changedE2e.some((file) => helpers.includes(file) && reach.has(file)) || packageFiles.some((file) => reach.has(file)))
        {
            changedSpecs.add(spec);
        }
    }

    const specs = [];
    const skipped = [];

    for (const spec of allSpecs)
    {
        if (changedSpecs.has(spec))
        {
            specs.push({ file: spec, why: "스펙이나 스펙의 도우미 파일이 바뀜" });
            continue;
        }

        if (affectedRoutes.size === 0)
        {
            skipped.push(spec);
            continue;
        }

        const own = literalsOf(textWithHelpers(spec));
        const covered = coverage(own);
        const hit = [...affectedRoutes].find(([route]) => [...covered].some((literal) => overlaps(literal, route)));

        if (own.size === 0)
        {
            specs.push({ file: spec, why: "닿는 주소를 알 수 없어 항상 실행된다" });
        }
        else if (hit !== undefined)
        {
            const direct = [...own].some((literal) => overlaps(literal, hit[0]));

            specs.push({ file: spec, why: `${hit[1]} → ${hit[0]}${direct ? "" : "(링크로 닿음)"}` });
        }
        else
        {
            skipped.push(spec);
        }
    }

    return {
        mode: "narrow",
        reason: affectedRoutes.size === 0 && changedSpecs.size === 0 ? "e2e 가 닿는 화면의 변경 없음" : `바뀐 화면 ${[...affectedRoutes.keys()].join(", ") || "없음"}`,
        specs,
        skipped,
    };
};
