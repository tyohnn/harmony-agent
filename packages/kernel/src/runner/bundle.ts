import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { Schema } from "effect";

import { SAMPLE_PROJECT } from "../workspace";
import type { RunnerBundle, SandboxFile } from "./sandbox-port";

/**
 * 샌드박스에 싣는 것들(실행 구조 C-6): 실행기 묶음과 본보기 저장소의 파일. 서버가 디스크에서 읽어 샌드박스에 쓴다.
 *
 * ⚠ 묶음은 `scripts/build-runner.mjs` 가 `packages/kernel/dist/runner/` 에 짓는다. 창의 빌드가 먼저 짓고 Vercel 함수에 함께 싣는다(`next.config.ts`).
 *    로컬에서 묶음이 없으면 한 번 지어 쓰고, Vercel 에서는 짓지 않고 던진다.
 */
export const RUNNER_BUNDLE_DIR = join("packages", "kernel", "dist", "runner");

const BundleInfo = Schema.Struct({ hash: Schema.String, sdk: Schema.String });

/** 실행기 묶음을 읽는다. 없으면 로컬에서 한 번 짓는다. 짓지도 읽지도 못하면 던진다 */
export const runnerBundle = (root: string): RunnerBundle =>
{
    const dir = join(root, RUNNER_BUNDLE_DIR);
    const info = join(dir, "runner.json");

    // ⚠ Vercel 에서는 짓지 않는다. 빌드가 지어 실었어야 하고, 요청 안에서 esbuild 를 돌리면 이벤트 루프가 막힌다
    if (!existsSync(info) && process.env.VERCEL !== undefined)
    {
        throw new Error("실행기 묶음이 함수에 실리지 않았어요. 창의 build 가 scripts/build-runner.mjs 를 먼저 돌렸는지 봐 주세요.");
    }

    if (!existsSync(info))
    {
        const built = spawnSync(process.execPath, [join(root, "scripts", "build-runner.mjs")], { cwd: root, encoding: "utf8" });

        if (built.status !== 0)
        {
            throw new Error(`실행기 묶음을 짓지 못했어요: ${built.stderr.slice(-500)}`);
        }
    }

    const { hash, sdk } = Schema.decodeUnknownSync(Schema.fromJsonString(BundleInfo))(readFileSync(info, "utf8"));

    return { code: readFileSync(join(dir, "runner.mjs")), hash, sdk };
};

/** 본보기 저장소의 파일. 처음 여는 자리의 작업 폴더에 펼친다. 링크는 따라가지 않는다 */
export const sampleFiles = (root: string): ReadonlyArray<SandboxFile> =>
{
    const base = join(root, SAMPLE_PROJECT);

    const walk = (dir: string): Array<SandboxFile> =>
        readdirSync(dir).flatMap((name) =>
        {
            const path = join(dir, name);
            const stat = lstatSync(path);

            if (stat.isDirectory())
            {
                return name === ".git" || name === "node_modules" ? [] : walk(path);
            }

            return stat.isFile() ? [{ path: relative(base, path).split(sep).join("/"), content: readFileSync(path) }] : [];
        });

    return existsSync(base) ? walk(base) : [];
};
