/**
 * 공간의 파일 목록을 나무로 세운다. 드라이브는 폴더를 따로 두지 않고 경로만 적으므로, 경로의 앞 조각을 폴더로 읽는다.
 *
 * ⚠ 같은 이름의 파일과 폴더가 함께 설 수 있다(`notes` 와 `notes/a.md`). DB 가 경로를 한 줄씩 따로 두기 때문이다.
 *    그래서 줄의 키는 경로만이 아니라 종류와 경로를 함께 쓴다(`nodeKey`).
 * ⚠ 한 폴더 안에서는 폴더가 먼저, 그다음 파일이 이름 차례로 선다.
 * ⚠ 공간 맨 위의 `memory/` 는 그 공간의 메모리다(2026-11-06). 「메모리」라는 이름으로 맨 앞에 선다. 경로는 그대로 `memory/…` 다.
 *    공간이 아닌 폴더(스킬의 버전)는 `{ memory: false }` 로 세워 `memory/` 도 여느 폴더로 둔다.
 */
export interface DriveNode
{
    readonly kind: "dir" | "file";
    readonly name: string;
    readonly path: string;
    readonly children: ReadonlyArray<DriveNode>;
}

/** 공간 맨 위의 메모리 폴더 */
const MEMORY_DIR = "memory";

interface Building
{
    readonly dirs: Map<string, Building>;
    readonly files: Set<string>;
}

const empty = (): Building => ({ dirs: new Map(), files: new Set() });

const join = (parent: string, name: string): string => (parent === "" ? name : `${parent}/${name}`);

const freeze = (node: Building, parent: string, memory: boolean): ReadonlyArray<DriveNode> =>
{
    const byName = (left: string, right: string): number => left.localeCompare(right);
    const memoryFirst = (left: string, right: string): number => (memory && parent === "" ? Number(right === MEMORY_DIR) - Number(left === MEMORY_DIR) : 0) || byName(left, right);
    const dirs = [...node.dirs.keys()].sort(memoryFirst).map((name): DriveNode => ({
        kind: "dir",
        name,
        path: join(parent, name),
        children: freeze(node.dirs.get(name) ?? empty(), join(parent, name), memory),
    }));
    const files = [...node.files].sort(byName).map((name): DriveNode => ({ kind: "file", name, path: join(parent, name), children: [] }));

    return [...dirs, ...files];
};

export const buildTree = (paths: ReadonlyArray<string>, options: { readonly memory?: boolean } = {}): ReadonlyArray<DriveNode> =>
{
    const root = empty();

    for (const path of paths)
    {
        const parts = path.split("/").filter((part) => part !== "");
        const name = parts.pop();

        if (name === undefined)
        {
            continue;
        }

        let node = root;

        for (const part of parts)
        {
            const next = node.dirs.get(part) ?? empty();

            node.dirs.set(part, next);
            node = next;
        }

        node.files.add(name);
    }

    return freeze(root, "", options.memory ?? true);
};

/** 나무의 모든 폴더 경로. 처음부터 다 펴 둘 때 쓴다 */
export const folderPaths = (nodes: ReadonlyArray<DriveNode>): ReadonlyArray<string> =>
    nodes.flatMap((node) => (node.kind === "dir" ? [node.path, ...folderPaths(node.children)] : []));

/** 그 파일을 담은 폴더들의 경로. 연 파일이 보이도록 펼칠 폴더다(`a/b/c.md` → `a` · `a/b`) */
export const ancestors = (path: string): ReadonlyArray<string> =>
{
    const parts = path.split("/").filter((part) => part !== "");

    return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/"));
};

export const nodeKey = (node: Pick<DriveNode, "kind" | "path">): string => `${node.kind}:${node.path}`;

/** 공간 맨 위의 메모리 폴더인가 */
export const isMemoryFolder = (node: Pick<DriveNode, "kind" | "path">): boolean => node.kind === "dir" && node.path === MEMORY_DIR;

/** 나무에 보이는 이름. 메모리 폴더는 「메모리」다 */
export const nodeLabel = (node: DriveNode): string => (isMemoryFolder(node) ? "메모리" : node.name);
