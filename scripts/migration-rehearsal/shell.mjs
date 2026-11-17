/**
 * 리허설이 바깥에 닿는 데 함께 쓰는 것. 명령 실행 · SQL 이름과 값의 따옴표 · 스냅샷을 두는 위치다
 */

import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { REMOTE_REF } from "./plan.mjs";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** 스냅샷을 두는 위치. 저장소 밖이다 */
export const cacheDir = () => join(process.env.REHEARSAL_CACHE ?? join(homedir(), ".cache/os-playground-rehearsal"), REMOTE_REF);

export const sh = (command, args, options = {}) =>
{
    const result = spawnSync(command, args, {
        cwd: options.cwd ?? repoRoot,
        input: options.input,
        encoding: "utf8",
        maxBuffer: 1024 * 1024 * 1024,
        env: { ...process.env, ...options.env },
        timeout: options.timeout,
    });

    return { ok: result.status === 0, stdout: result.stdout ?? "", stderr: result.stderr ?? "", output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
};

export const quoteLiteral = (text) => `'${text.replace(/'/g, "''")}'`;
export const quoteIdent = (name) => `"${name.replace(/"/g, "\"\"")}"`;
export const qualified = (schema, name) => `${quoteIdent(schema)}.${quoteIdent(name)}`;
