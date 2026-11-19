import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

import { runnerKind } from "./runner/kind";

/**
 * 세션마다 본보기 저장소를 새로 복사해 작업 폴더로 준다. 에이전트가 고친 것이 본보기를 더럽히지 않는다.
 *
 * ⚠ **작업 폴더는 저장소 밖(임시 폴더)에 둔다.** 클로드 코드는 작업 폴더에서 위로 올라가며 만나는 CLAUDE.md 를 모두
 *    읽고, git 의 뿌리를 프로젝트로 삼아 기억을 둔다. 저장소 안의 `.sessions/` 에 두었더니 에이전트가 이 저장소의 CLAUDE.md 를
 *    읽고 `git rev-parse` 가 이 저장소를 가리켰다(2026-11-04 첫 녹화). 본보기는 남의 저장소처럼 따로 서야 한다.
 * ⚠ **작업 폴더를 제 git 저장소로 만든다.** 실제 프로젝트처럼 첫 커밋을 하나 둔다. 에이전트가 `git diff` 로 고친 것을 볼 수 있다.
 * ⚠ **펼칠 원본(`Seed`)은 본보기이거나 환경이 선택한 깃허브 저장소다**(2026-11-08, `repository-seed.ts`). 저장소면 첫 커밋에 저장소와 커밋을 적고,
 *    원격(origin)은 토큰 없는 주소로 둔다.
 * ⚠ **처음 세울 때만 펼친다.** 이미 있는 폴더는 원본이 바뀌어도 건드리지 않는다. 옆 폴더에 다 펼친 뒤 이름을 바꿔 세우므로, 펼치다 실패하면
 *    폴더가 서지 않고 다음에 다시 펼친다.
 * ⚠ 임시 폴더는 컴퓨터가 다시 켜지면 비워질 수 있다. 지난 세션을 이어 갈 때 폴더가 없으면 본보기를 다시 복사한다. 고친 것은
 *    사라지지만 대화는 SDK 의 세션 기록이 기억한다.
 */
export const SAMPLE_PROJECT = join("examples", "sample-project");

/**
 * 본보기를 펼치는가(`KERNEL_SAMPLE_PROJECT`: `on` · `off`). 비우면 로컬은 펼치고 운영(Vercel)은 펼치지 않는다.
 *
 * ⚠ **본보기는 녹화 · 테스트 · 로컬 실물의 재료다.** 운영의 에이전트가 할일 메모 저장소를 들고 시작하면 안 된다(2026-11-08 사람의 결정).
 *    운영은 빈 작업 폴더로 시작하고, 일할 저장소는 환경이 선택하게 된다(따로 짓는다).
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

/**
 * 서버가 에이전트의 폴더(자리의 작업 폴더 · 고용한 에이전트의 옛 홈)를 제 디스크에 펼치는가. 샌드박스 실행기면 펼치지 않는다(2026-11-15).
 *
 * ⚠ 샌드박스 실행기에서는 자리의 디스크가 그 자리의 샌드박스에 있다. 작업 폴더는 샌드박스가 처음 뜰 때 펼치고(`runner/sandbox-install.ts` 의 `ensureWork`),
 *    명세의 경로도 샌드박스의 경로로 바뀐다(`runner/sandbox.ts` 의 `sandboxSpec`). 서버(Vercel 함수)의 디스크에 펼친 폴더는 아무도 읽지 않고,
 *    함수의 홈 폴더에는 쓸 수 없어 세션을 열다가 멈췄다(`ENOENT: mkdir '/home/sbx_user1051/.os-playground/seats/…'`).
 */
export const plantsOnServer = (env: NodeJS.ProcessEnv = process.env): boolean => runnerKind(env) !== "sandbox";

export const workspacesDir = (env: NodeJS.ProcessEnv = process.env): string =>
    (env.KERNEL_WORKSPACES ?? "") === "" ? join(tmpdir(), "os-playground", "sessions") : (env.KERNEL_WORKSPACES ?? "");

export const workspacePath = (id: string): string => join(workspacesDir(), id);

/** 작업 폴더에 펼칠 파일 하나. 경로는 `/` 로 잇는다 */
export interface SeedFile
{
    readonly path: string;
    readonly content: Uint8Array;
    /** 실행 비트가 있는 파일인지. 스크립트가 펼친 뒤에도 실행되게 한다 */
    readonly executable?: boolean;
}

/** 작업 폴더를 펼칠 원본. 파일 · 첫 커밋의 메시지 · 원격 주소(토큰 없는) */
export interface Seed
{
    readonly files: ReadonlyArray<SeedFile>;
    readonly message: string;
    readonly remote?: string;
}

/** 폴더 아래의 파일. `.git` 과 `node_modules` 는 건너뛰고 링크는 따라가지 않는다 */
export const treeFiles = (base: string): ReadonlyArray<SeedFile> =>
{
    const walk = (dir: string): Array<SeedFile> =>
        readdirSync(dir).flatMap((name) =>
        {
            const path = join(dir, name);
            const stat = lstatSync(path);

            if (stat.isDirectory())
            {
                return name === ".git" || name === "node_modules" ? [] : walk(path);
            }

            return stat.isFile() ? [{ path: relative(base, path).split(sep).join("/"), content: readFileSync(path), ...((stat.mode & 0o111) === 0 ? {} : { executable: true }) }] : [];
        });

    return existsSync(base) ? walk(base) : [];
};

export const SAMPLE_MESSAGE = "본보기 저장소";

/** 본보기 저장소 */
export const sampleSeed = (root: string): Seed => ({ files: treeFiles(join(root, SAMPLE_PROJECT)), message: SAMPLE_MESSAGE });

const git = (cwd: string, args: ReadonlyArray<string>): void =>
{
    execFileSync("git", ["-c", "user.name=OS Playground", "-c", "user.email=playground@localhost", ...args], { cwd, stdio: "ignore" });
};

/**
 * 원본을 옆 폴더에 펼친 뒤 `dir` 로 세운다. 샌드박스로 실행되지 않으면 제 git 저장소로 만든다.
 *
 * ⚠ **샌드박스로 실행되면 서버는 git 저장소를 만들지 않고 파일만 펼친다.** 에이전트는 샌드박스 디스크에서 일하고 그 저장소는
 *    샌드박스 어댑터가 같은 원본으로 세운다(`runner/sandbox.ts`). 서버의 폴더는 첨부 같은 서버 쪽 자리일 뿐이라 git 이 필요 없고, Vercel 함수에는
 *    git 도 없다(2026-11-08 운영에서 `spawnSync git ENOENT` 로 세션이 열리지 않았다).
 */
const plant = (dir: string, seed: Seed, ignored: ReadonlyArray<string>, env: NodeJS.ProcessEnv): string =>
{
    const staging = `${dir}.seeding-${process.pid}-${Date.now()}`;

    mkdirSync(staging, { recursive: true });

    try
    {
        for (const file of seed.files)
        {
            const target = join(staging, ...file.path.split("/"));

            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, file.content, { mode: file.executable === true ? 0o755 : 0o644 });
        }

        if (runnerKind(env) !== "sandbox")
        {
            git(staging, ["init", "-q", "-b", "main"]);
            appendFileSync(join(staging, ".git", "info", "exclude"), ["", ".attachments/", ...ignored, ""].join("\n"));
            git(staging, ["add", "-A"]);
            git(staging, ["commit", "-q", "--allow-empty", "-m", seed.message]);

            if (seed.remote !== undefined)
            {
                git(staging, ["remote", "add", "origin", seed.remote]);
            }
        }

        renameSync(staging, dir);
    }
    finally
    {
        rmSync(staging, { recursive: true, force: true });
    }

    return dir;
};

/** 폴더에 본보기 저장소를 펼친다(운영은 빈 폴더, `seedsSample`). `ignored` 는 git 이 보지 않을 자리다. 이미 있으면 그대로 쓴다 */
export const seedFolder = (root: string, dir: string, ignored: ReadonlyArray<string> = [], env: NodeJS.ProcessEnv = process.env): string =>
{
    if (existsSync(dir))
    {
        return dir;
    }

    mkdirSync(dirname(dir), { recursive: true });

    return plant(dir, seedsSample(env) ? sampleSeed(root) : { files: [], message: SAMPLE_MESSAGE }, ignored, env);
};

/**
 * 폴더에 원본을 펼친다. 이미 있으면 원본을 읽지도 않고 그대로 쓴다. 원본을 읽다 던지면 폴더는 서지 않고 그대로 던진다.
 */
export const seedFolderFrom = async (dir: string, seed: () => Promise<Seed>, ignored: ReadonlyArray<string> = [], env: NodeJS.ProcessEnv = process.env): Promise<string> =>
{
    if (existsSync(dir))
    {
        return dir;
    }

    const planted = await seed();

    if (existsSync(dir))
    {
        return dir;
    }

    mkdirSync(dirname(dir), { recursive: true });

    return plant(dir, planted, ignored, env);
};

/** 세션의 작업 폴더를 마련한다. 이미 있으면 그대로 쓴다 */
export const prepareWorkspace = (root: string, id: string): string => seedFolder(root, workspacePath(id));
