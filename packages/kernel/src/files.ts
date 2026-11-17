import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

/**
 * 작업 폴더의 파일. 오른쪽의 「파일」 칸이 나무와 내용을 읽는다.
 *
 * ⚠ **작업 폴더 밖은 읽지 않는다.** 주소로 받은 경로를 풀어 작업 폴더 안인지 본다. `../` 로 나가는 경로를 막는다.
 * ⚠ `.git` 과 `node_modules` 는 나무에 세우지 않는다. 파일 내용은 512KB 까지만 텍스트로 읽는다.
 */
const SKIP = new Set([".git", "node_modules"]);
const MAX_READ = 512 * 1024;

export interface FileNode
{
    readonly path: string;
    readonly name: string;
    readonly kind: "file" | "dir";
    readonly children?: ReadonlyArray<FileNode>;
}

const walk = (root: string, dir: string, depth: number): ReadonlyArray<FileNode> =>
{
    if (depth > 8)
    {
        return [];
    }

    return readdirSync(dir, { withFileTypes: true })
        .filter((entry) => !SKIP.has(entry.name))
        .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
        .map((entry): FileNode =>
        {
            const full = join(dir, entry.name);
            const path = relative(root, full).split(sep).join("/");

            return entry.isDirectory()
                ? { path, name: entry.name, kind: "dir", children: walk(root, full, depth + 1) }
                : { path, name: entry.name, kind: "file" };
        });
};

export const fileTree = (cwd: string): ReadonlyArray<FileNode> => (existsSync(cwd) ? walk(cwd, cwd, 0) : []);

/** 작업 폴더 안의 경로면 그 절대 경로를, 밖이면 `undefined` 를 돌려준다 */
export const insideWorkspace = (cwd: string, path: string): string | undefined =>
{
    const full = resolve(cwd, path);

    return full === cwd || full.startsWith(`${cwd}${sep}`) ? full : undefined;
};

export type FileRead =
    | { readonly ok: true; readonly path: string; readonly text: string; readonly truncated: boolean }
    | { readonly ok: false; readonly reason: "outside" | "missing" | "binary" };

export const readWorkspaceFile = (cwd: string, path: string): FileRead =>
{
    const full = insideWorkspace(cwd, path);

    if (full === undefined)
    {
        return { ok: false, reason: "outside" };
    }

    if (!existsSync(full) || !statSync(full).isFile())
    {
        return { ok: false, reason: "missing" };
    }

    const bytes = readFileSync(full);
    const head = bytes.subarray(0, MAX_READ);

    if (head.includes(0))
    {
        return { ok: false, reason: "binary" };
    }

    return { ok: true, path, text: head.toString("utf8"), truncated: bytes.length > MAX_READ };
};
