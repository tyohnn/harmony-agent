import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * 세션마다 본보기 저장소를 새로 복사해 작업 폴더로 준다. 에이전트가 고친 것이 본보기를 더럽히지 않는다.
 *
 * ⚠ **작업 폴더는 저장소 밖(임시 폴더)에 둔다.** 클로드 코드는 작업 폴더에서 위로 올라가며 만나는 CLAUDE.md 를 모두
 *    읽고, git 의 뿌리를 프로젝트로 삼아 기억을 둔다. 저장소 안의 `.sessions/` 에 두었더니 에이전트가 이 저장소의 CLAUDE.md 를
 *    읽고 `git rev-parse` 가 이 저장소를 가리켰다(2026-11-04 첫 녹취). 본보기는 남의 저장소처럼 따로 서야 한다.
 * ⚠ **작업 폴더를 제 git 저장소로 만든다.** 실제 프로젝트처럼 첫 커밋을 하나 둔다. 에이전트가 `git diff` 로 고친 것을 볼 수 있다.
 */
export const SAMPLE_PROJECT = join("examples", "sample-project");

export const workspacesDir = (env: NodeJS.ProcessEnv = process.env): string =>
    (env.KERNEL_WORKSPACES ?? "") === "" ? join(tmpdir(), "os-playground", "sessions") : (env.KERNEL_WORKSPACES ?? "");

const git = (cwd: string, args: ReadonlyArray<string>): void =>
{
    execFileSync("git", ["-c", "user.name=OS Playground", "-c", "user.email=playground@localhost", ...args], { cwd, stdio: "ignore" });
};

export const prepareWorkspace = (root: string, id: string): string =>
{
    const cwd = join(workspacesDir(), id);

    mkdirSync(workspacesDir(), { recursive: true });
    cpSync(join(root, SAMPLE_PROJECT), cwd, { recursive: true });
    git(cwd, ["init", "-q", "-b", "main"]);
    git(cwd, ["add", "-A"]);
    git(cwd, ["commit", "-q", "-m", "본보기 저장소"]);

    return cwd;
};
