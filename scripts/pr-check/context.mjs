/**
 * `pr-check.mjs` 와 그 조각들이 함께 쓰는 모듈이다. 저장소의 루트 · 설정 · 명령 실행이 여기 있다
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createConnection } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const configPath = join(repoRoot, "scripts/pr-check.config.mjs");

if (!existsSync(configPath))
{
    console.error("scripts/pr-check.config.mjs 가 없습니다. dev-playbook 의 scripts/pr-check.config.example.mjs 를 복사해 이 저장소에 맞춥니다.");
    process.exit(2);
}

/** 이 저장소에 맞추는 값이다. 형식은 `pr-check.config.example.mjs` 의 헤더 주석이 정본이다 */
export const { default: config } = await import(pathToFileURL(configPath).href);

export const RUNNER = config.runner ?? "turbo";
export const STACK_PORTS = config.stack?.ports ?? [];
export const VERCEL_ORG = config.vercel?.org;
export const VERCEL_PROJECTS = config.vercel?.projects ?? {};
export const VERCEL_NODE_MAJOR = config.vercel?.nodeMajor;
export const E2E_APPS = config.e2e?.apps ?? {};
export const SCREEN_PATTERN = new RegExp(config.screens?.pattern ?? "^(apps\\/[^/]+\\/src)\\/.+\\.tsx?$");
export const SCREEN_DIRS = config.screens?.dirs ?? ["apps"];
export const COPY_PATTERN = new RegExp(config.screens?.copyPattern ?? "^(apps\\/[^/]+\\/src)\\/.+\\.(tsx?|mdx)$");

export const run = (command, args, options = {}) =>
{
    const result = spawnSync(command, args, {
        cwd: options.cwd ?? repoRoot,
        env: { ...process.env, ...options.env },
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
        timeout: options.timeout,
        stdio: ["ignore", "pipe", "pipe"],
    });
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;

    if (!options.quiet)
    {
        process.stdout.write(output);
    }

    return {
        ok: result.status === 0,
        output,
        stdout: result.stdout ?? "",
        timedOut: result.error?.code === "ETIMEDOUT",
        spawnFailed: result.error?.code === "ENOENT",
    };
};

export const portOpen = (port) =>
    new Promise((resolvePort) =>
    {
        const socket = createConnection({ host: "127.0.0.1", port });
        socket.once("connect", () =>
        {
            socket.destroy();
            resolvePort(true);
        });
        socket.once("error", () => resolvePort(false));
    });
