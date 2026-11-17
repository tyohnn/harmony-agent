/**
 * 이어 실행되기의 지문과 앞선 실행의 결과다. 같은 코드로 다시 호출하면 통과한 칸을 건너뛴다
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { repoRoot, run } from "./context.mjs";

/**
 * 이번 코드의 지문이다. 앞선 실행의 결과를 이어 쓸 수 있는지를 이것으로 구분한다. HEAD 와 기준의 갈림점과 커밋하지 않은
 * 변경(추적하지 않는 파일의 내용까지)이 모두 같아야 같은 지문이다.
 */
export const codeFingerprint = (base) =>
{
    const hash = createHash("sha256");
    const untracked = run("git", ["ls-files", "--others", "--exclude-standard"], { quiet: true }).stdout.split("\n").filter(Boolean).sort();

    hash.update(run("git", ["rev-parse", "HEAD"], { quiet: true }).stdout);
    hash.update(run("git", ["merge-base", base, "HEAD"], { quiet: true }).stdout);
    hash.update(run("git", ["diff", "HEAD", "--binary"], { quiet: true }).stdout);

    for (const path of untracked)
    {
        hash.update(path);

        try
        {
            hash.update(readFileSync(join(repoRoot, path)));
        }
        catch
        {
            hash.update("(읽지 못함)");
        }
    }

    return hash.digest("hex");
};

export const STATE_PATH = join(repoRoot, ".pr-check/state.json");
export const LAST_RUN_DIR = join(repoRoot, ".pr-check/last-run");

/** 앱마다 남겨 두는 Playwright 의 `.last-run.json` 사본이다. 이어 실행될 때 `--last-failed` 가 이것을 읽는다 */
export const lastRunCopy = (name) => join(LAST_RUN_DIR, `${name.replace(/\W+/g, "_")}.json`);

export const emptyState = (fingerprint) => ({ fingerprint, e2e: {}, vercel: {} });

/** 앞선 실행이 남긴 결과다. 지문이 다르면 빈 것으로 본다 */
export const readState = (fingerprint) =>
{
    try
    {
        const state = JSON.parse(readFileSync(STATE_PATH, "utf8"));

        if (state.fingerprint === fingerprint)
        {
            return state;
        }
    }
    catch
    {
        // 처음 실행하거나 파일이 깨졌으면 처음부터 실행된다
    }

    return emptyState(fingerprint);
};

export const writeState = (state) =>
{
    mkdirSync(dirname(STATE_PATH), { recursive: true });
    writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 4)}\n`);
};
