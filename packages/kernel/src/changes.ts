import { execFileSync } from "node:child_process";

import type { ChangedFile } from "@os-playground/session";

/**
 * 작업 폴더에서 바뀐 파일. 처음 복사한 본보기(첫 커밋)와 지금을 견준다. 에이전트가 커밋해도 바뀐 것으로 남는다.
 *
 * ⚠ 새로 만든 파일도 세려고 `git add --intent-to-add` 로 색인에 자리만 잡는다. 내용은 담지 않는다.
 * ⚠ 패치는 200,000자에서 자른다. 사건 하나가 녹취와 흐름을 막지 않게 한다.
 */
const MAX_PATCH = 200_000;

const git = (cwd: string, args: ReadonlyArray<string>): string =>
    execFileSync("git", ["-c", "core.quotepath=off", ...args], { cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });

const baseCommit = (cwd: string): string => git(cwd, ["rev-list", "--max-parents=0", "HEAD"]).trim().split("\n")[0] ?? "HEAD";

export const parseNumstat = (text: string): ReadonlyArray<ChangedFile> =>
    text.split("\n").filter((line) => line.trim() !== "").flatMap((line): ReadonlyArray<ChangedFile> =>
    {
        const [added, removed, ...path] = line.split("\t");

        return path.length === 0 ? [] : [{ path: path.join("\t"), added: Number(added) || 0, removed: Number(removed) || 0 }];
    });

export interface WorkspaceChanges
{
    readonly files: ReadonlyArray<ChangedFile>;
    readonly patch: string;
}

export const workspaceChanges = (cwd: string): WorkspaceChanges =>
{
    git(cwd, ["add", "--all", "--intent-to-add"]);

    const base = baseCommit(cwd);
    const patch = git(cwd, ["diff", base]);

    return {
        files: parseNumstat(git(cwd, ["diff", "--numstat", base])),
        patch: patch.length > MAX_PATCH ? `${patch.slice(0, MAX_PATCH)}\n… 패치가 길어 잘랐어요` : patch,
    };
};
