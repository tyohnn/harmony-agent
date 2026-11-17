/**
 * 바뀐 파일에서 import 를 따라 닿는 파일을 찾는 그래프다. 워크스페이스 패키지의 입구(`exports`)까지 풀고, `e2e-select.mjs` 와 `skeleton-check.mjs` 가 함께 쓴다
 */

import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

export const CODE = /\.(tsx?|jsx?|mjs|css|json)$/;
const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".css", ".json"];

const IMPORT_PATTERN = /(?:from\s*|import\s*\(?\s*|require\(\s*)["']([^"']+)["']/g;
export const dependencySet = (workspaces, name) =>
{
    const seen = new Set();
    const queue = [name];

    while (queue.length > 0)
    {
        for (const dep of workspaces[queue.pop()]?.deps ?? [])
        {
            if (workspaces[dep] !== undefined && !seen.has(dep))
            {
                seen.add(dep);
                queue.push(dep);
            }
        }
    }

    return seen;
};

/** `exports` 의 값은 글자이거나 조건별 표(`{ types, default }`)다. 표면 실제로 로드되는 쪽을 먼저 선택한다 */
const exportTarget = (value) =>
{
    if (typeof value === "string")
    {
        return value;
    }

    if (value === null || typeof value !== "object")
    {
        return undefined;
    }

    for (const key of ["import", "default", "require", "types"])
    {
        const found = exportTarget(value[key]);

        if (found !== undefined)
        {
            return found;
        }
    }

    return undefined;
};

/** `exports` 를 입구 → 값의 표로 본다. 글자 하나면 `.` 입구 하나다 */
const exportsMapOf = (workspace) =>
    typeof workspace.exports === "string" ? { ".": workspace.exports } : workspace.exports ?? {};

/**
 * 워크스페이스 이름으로 시작하는 import(`@scope/pkg/입구`)를 그 패키지의 `exports` 로 풀어 저장소 안의 경로로 바꾼다. Node 와 같이 똑같은 입구를 먼저 보고,
 * 없으면 `*` 하나짜리 무늬 가운데 별 앞부분이 가장 긴 것을 선택해 갈아 끼운다
 */
const resolvePackage = (workspaces, specifier) =>
{
    const match = /^((?:@[^/]+\/)?[^/]+)(\/.*)?$/.exec(specifier);
    const workspace = match === null ? undefined : workspaces[match[1]];

    if (workspace?.exports === undefined)
    {
        return undefined;
    }

    const subpath = `.${match[2] ?? ""}`;
    const entries = Object.entries(exportsMapOf(workspace))
        .map(([key, value]) => [key, exportTarget(value)])
        .filter(([, target]) => target !== undefined);
    const exact = entries.find(([key]) => key === subpath);

    if (exact !== undefined)
    {
        return posix.join(workspace.dir, exact[1]);
    }

    let best;

    for (const [key, target] of entries)
    {
        const star = key.indexOf("*");

        if (star >= 0 && subpath.startsWith(key.slice(0, star)) && subpath.endsWith(key.slice(star + 1)) && subpath.length >= key.length - 1
            && (best === undefined || star > best.star))
        {
            best = { star, key, target };
        }
    }

    if (best !== undefined)
    {
        const middle = subpath.slice(best.star, subpath.length - (best.key.length - best.star - 1));

        return posix.join(workspace.dir, best.target.replace("*", middle));
    }

    return undefined;
};

/** 패키지의 입구가 가리키는 파일이다. `*` 무늬는 그 무늬에 맞는 파일 모두다 */
export const exportEntries = (io, workspace) =>
{
    const entries = [];

    for (const value of Object.values(exportsMapOf(workspace)))
    {
        const target = exportTarget(value);

        if (target === undefined)
        {
            continue;
        }

        const path = posix.join(workspace.dir, target);
        const star = path.indexOf("*");

        if (star < 0)
        {
            entries.push(path);
            continue;
        }

        const [head, tail] = [path.slice(0, star), path.slice(star + 1)];

        entries.push(...io.list(posix.dirname(head)).filter((file) => file.startsWith(head) && file.endsWith(tail)));
    }

    return entries.filter((file) => io.exists(file));
};

const resolveImport = (io, from, specifier, graph) =>
{
    const { srcRoot, workspaces } = graph;

    // 상대 경로와 앱의 `@/` 별칭이 아니면 워크스페이스 패키지로 풀어 본다. 워크스페이스가 아닌 외부 패키지는 풀리지 않고 버려진다
    if (!specifier.startsWith(".") && !specifier.startsWith("@/"))
    {
        const resolved = resolvePackage(workspaces, specifier);

        return resolved !== undefined && io.exists(resolved) ? resolved : undefined;
    }

    // `@/` 는 앱의 별칭이다. 패키지는 이 별칭을 쓰지 않는다
    const base = specifier.startsWith("@/") && from.startsWith(`${srcRoot}/`)
        ? posix.join(srcRoot, specifier.slice(2))
        : specifier.startsWith(".") ? posix.join(posix.dirname(from), specifier) : undefined;

    if (base === undefined)
    {
        return undefined;
    }

    for (const candidate of [...EXTENSIONS.map((ext) => `${base}${ext}`), ...EXTENSIONS.slice(1).map((ext) => `${base}/index${ext}`)])
    {
        if (io.exists(candidate) && CODE.test(candidate))
        {
            return candidate;
        }
    }

    return undefined;
};

const importsOf = (io, file, graph) =>
    [...(io.read(file) ?? "").matchAll(IMPORT_PATTERN)]
        .map((match) => resolveImport(io, file, match[1], graph))
        .filter((resolved) => resolved !== undefined);

/** 파일 하나에서 import 를 따라 닿는 파일 모두다. `skeleton-check.mjs` 도 바뀐 화면을 선택할 때 쓴다 */
export const reachableFrom = (io, start, graph) =>
{
    const seen = new Set([start]);
    const queue = [start];

    while (queue.length > 0)
    {
        for (const next of importsOf(io, queue.pop(), graph))
        {
            if (!seen.has(next))
            {
                seen.add(next);
                queue.push(next);
            }
        }
    }

    return seen;
};
/** 디스크를 읽는 `io` 다. `list` 는 git 이 아는 파일만 돌려줘서 `node_modules` 와 빌드 산출물이 섞이지 않는다 */
export const diskIo = (root, tracked) =>
{
    const cache = new Map();
    const set = new Set(tracked);

    return {
        read: (path) =>
        {
            if (!cache.has(path))
            {
                try
                {
                    cache.set(path, readFileSync(join(root, path), "utf8"));
                }
                catch
                {
                    cache.set(path, undefined);
                }
            }

            return cache.get(path);
        },
        // git 의 목록에는 작업 폴더에서 삭제한 파일도 남아 있으므로 디스크도 함께 본다
        exists: (path) => set.has(path) && existsSync(join(root, path)),
        list: (dir) => tracked.filter((path) => path.startsWith(`${dir}/`)),
    };
};

/** 워크스페이스 이름 → 폴더와 워크스페이스끼리의 의존이다 */
export const readWorkspaces = (root, tracked) =>
{
    const workspaces = {};

    for (const file of tracked.filter((path) => /^(apps|packages)\/[^/]+\/package\.json$/.test(path)))
    {
        const json = JSON.parse(readFileSync(join(root, file), "utf8"));

        workspaces[json.name] = {
            dir: posix.dirname(file),
            deps: Object.keys({ ...json.dependencies, ...json.devDependencies, ...json.peerDependencies }).filter((name) => name.length > 0),
            exports: json.exports,
        };
    }

    return workspaces;
};
