import { cleanPath, pathProblem, SKILL_ENTRY_PATH } from "./skillText";

/**
 * 스킬 만들기 다이얼로그의 파일 나무(2026-11-10, VS Code 처럼 폴더 만들기 · 파일 만들기를 나눠 들어간다). DB 의 스킬 버전은 경로(`scripts/run.sh`)의 목록이고
 * 폴더는 경로에서 나온다. 빈 폴더를 적을 곳이 없으므로 다이얼로그에서는 서지만 파일이 하나도 없으면 올리지 않는다.
 *
 * ⚠ 맨 위의 `SKILL.md` 는 항상 첫 줄이고 삭제하지 못한다. 폴더가 먼저, 그다음 파일이고 각각 이름 차례다.
 */
export interface TreeRow
{
    readonly kind: "folder" | "file";
    /** 폴더 안의 전체 경로 */
    readonly path: string;
    readonly name: string;
    readonly depth: number;
}

const byName = (left: string, right: string): number => left.localeCompare(right, "ko");

const parentOf = (path: string): string => path.split("/").slice(0, -1).join("/");

const nameOf = (path: string): string => path.split("/").at(-1) ?? path;

/** 경로에 든 모든 폴더(`a/b/c.md` → `a` · `a/b`) */
const ancestorsOf = (path: string): ReadonlyArray<string> => path.split("/").slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join("/"));

/** 나무의 줄. `SKILL.md` 가 맨 앞이고 폴더 안은 한 겹 들여 이어진다 */
export const treeRows = (files: ReadonlyArray<string>, folders: ReadonlyArray<string>): ReadonlyArray<TreeRow> =>
{
    const allFolders = [...new Set([...folders, ...files.flatMap(ancestorsOf)])];
    const rows: Array<TreeRow> = [{ kind: "file", path: SKILL_ENTRY_PATH, name: SKILL_ENTRY_PATH, depth: 0 }];

    const walk = (parent: string, depth: number): void =>
    {
        for (const folder of allFolders.filter((each) => parentOf(each) === parent).sort(byName))
        {
            rows.push({ kind: "folder", path: folder, name: nameOf(folder), depth });
            walk(folder, depth + 1);
        }

        for (const file of files.filter((each) => parentOf(each) === parent).sort(byName))
        {
            rows.push({ kind: "file", path: file, name: nameOf(file), depth });
        }
    };

    walk("", 0);

    return rows;
};

export const joinPath = (parent: string, name: string): string => (parent === "" ? name.trim() : `${parent}/${name.trim()}`);

/** 새 파일 · 폴더의 이름에서 나는 문제. 없으면 `undefined` */
export const creationProblem = (kind: "file" | "folder", parent: string, name: string, files: ReadonlyArray<string>, folders: ReadonlyArray<string>): string | undefined =>
{
    const path = cleanPath(joinPath(parent, name));

    if (kind === "file")
    {
        return pathProblem(path, files.map(cleanPath));
    }

    if (name.trim() === "")
    {
        return "폴더 이름을 적어 주세요.";
    }

    if (path.split("/").some((part) => part === "" || part === "." || part === ".." || part.startsWith(".")))
    {
        return "숨김 폴더나 상위 폴더는 쓸 수 없어요.";
    }

    return folders.includes(path) || files.some((file) => file === path) ? "같은 이름이 있어요." : undefined;
};

/** 폴더를 삭제할 때 함께 삭제되는 파일들 */
export const filesUnder = (folder: string, files: ReadonlyArray<string>): ReadonlyArray<string> => files.filter((file) => file.startsWith(`${folder}/`));

/** 폴더를 삭제하고 남는 폴더들(그 폴더와 그 아래 폴더를 뺀다) */
export const foldersWithout = (folder: string, folders: ReadonlyArray<string>): ReadonlyArray<string> => folders.filter((each) => each !== folder && !each.startsWith(`${folder}/`));
