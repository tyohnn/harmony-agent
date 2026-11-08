import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { runnerKind } from "./runner/kind";

/**
 * 세션마다 본보기 저장소를 새로 복사해 작업 폴더로 준다. 에이전트가 고친 것이 본보기를 더럽히지 않는다.
 *
 * ⚠ **작업 폴더는 저장소 밖(임시 폴더)에 둔다.** 클로드 코드는 작업 폴더에서 위로 올라가며 만나는 CLAUDE.md 를 모두
 *    읽고, git 의 뿌리를 프로젝트로 삼아 기억을 둔다. 저장소 안의 `.sessions/` 에 두었더니 에이전트가 이 저장소의 CLAUDE.md 를
 *    읽고 `git rev-parse` 가 이 저장소를 가리켰다(2026-11-04 첫 녹취). 본보기는 남의 저장소처럼 따로 서야 한다.
 * ⚠ **작업 폴더를 제 git 저장소로 만든다.** 실제 프로젝트처럼 첫 커밋을 하나 둔다. 에이전트가 `git diff` 로 고친 것을 볼 수 있다.
 * ⚠ 임시 폴더는 컴퓨터가 다시 켜지면 비워질 수 있다. 지난 세션을 이어 갈 때 폴더가 없으면 본보기를 다시 복사한다. 고친 것은
 *    사라지지만 대화는 SDK 의 세션 기록이 기억한다.
 */
export const SAMPLE_PROJECT = join("examples", "sample-project");

/**
 * 본보기를 펼치는가(`KERNEL_SAMPLE_PROJECT`: `on` · `off`). 비우면 로컬은 펼치고 운영(Vercel)은 펼치지 않는다.
 *
 * ⚠ **본보기는 녹취 · 테스트 · 로컬 실물의 재료다.** 운영의 에이전트가 할일 메모 저장소를 들고 시작하면 안 된다(2026-11-08 사람의 결정).
 *    운영은 빈 작업 폴더로 시작하고, 일할 저장소는 환경이 고르게 된다(따로 짓는다).
 */
export const seedsSample = (env: NodeJS.ProcessEnv = process.env): boolean =>
{
    switch (env.KERNEL_SAMPLE_PROJECT)
    {
        case "on":
            return true;
        case "off":
            return false;
        default:
            return env.VERCEL === undefined;
    }
};

export const workspacesDir = (env: NodeJS.ProcessEnv = process.env): string =>
    (env.KERNEL_WORKSPACES ?? "") === "" ? join(tmpdir(), "os-playground", "sessions") : (env.KERNEL_WORKSPACES ?? "");

export const workspacePath = (id: string): string => join(workspacesDir(), id);

const git = (cwd: string, args: ReadonlyArray<string>): void =>
{
    execFileSync("git", ["-c", "user.name=OS Playground", "-c", "user.email=playground@localhost", ...args], { cwd, stdio: "ignore" });
};

/**
 * 폴더에 본보기 저장소를 펼치고(운영은 빈 폴더, `seedsSample`), 샌드박스로 돌지 않으면 제 git 저장소로 만든다. `ignored` 는 git 이 보지 않을 자리다.
 *
 * ⚠ **샌드박스로 돌면 서버는 git 저장소를 만들지 않고 본보기만 펼친다.** 에이전트는 샌드박스 디스크에서 일하고 그 저장소는
 *    샌드박스 어댑터가 세운다(`runner/sandbox.ts`). 서버의 폴더는 첨부 같은 서버 쪽 자리일 뿐이라 git 이 필요 없고, Vercel 함수에는
 *    git 도 없다(2026-11-08 운영에서 `spawnSync git ENOENT` 로 세션이 열리지 않았다).
 */
export const seedFolder = (root: string, dir: string, ignored: ReadonlyArray<string> = [], env: NodeJS.ProcessEnv = process.env): string =>
{
    if (existsSync(dir))
    {
        return dir;
    }

    mkdirSync(dirname(dir), { recursive: true });

    if (seedsSample(env))
    {
        cpSync(join(root, SAMPLE_PROJECT), dir, { recursive: true });
    }
    else
    {
        mkdirSync(dir);
    }

    if (runnerKind(env) === "sandbox")
    {
        return dir;
    }

    git(dir, ["init", "-q", "-b", "main"]);
    appendFileSync(join(dir, ".git", "info", "exclude"), ["", ".attachments/", ...ignored, ""].join("\n"));
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-q", "--allow-empty", "-m", "본보기 저장소"]);

    return dir;
};

/** 세션의 작업 폴더를 마련한다. 이미 있으면 그대로 쓴다 */
export const prepareWorkspace = (root: string, id: string): string => seedFolder(root, workspacePath(id));
