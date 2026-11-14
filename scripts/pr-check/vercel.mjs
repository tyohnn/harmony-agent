/**
 * 앱 하나를 Vercel 의 빌드로 짓는다. CLI 는 버전을 고정해 호출한다
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { config, repoRoot, run, VERCEL_ORG } from "./context.mjs";

/**
 * Vercel CLI 는 PATH 에 기대지 않고 버전을 고정해 `npx` 로 호출한다. 클라우드 세션에는 CLI 가 깔려 있지 않고,
 * 올려 둔 버전이 제각각이면 같은 코드가 세션마다 다르게 빌드되기 때문이다. 버전을 올릴 때는 이 값만 고친다.
 */
export const VERCEL_CLI = config.vercel?.cli ?? ["npx", "--yes", "vercel@64.3.1"];

/** pull 은 네트워크 한 번이라 짧게, build 는 앱 하나를 통째로 짓기에 길게 잡는다. 넘기면 멈춘 것으로 보고 칸을 실패로 적는다 */
export const VERCEL_PULL_TIMEOUT_MS = 3 * 60 * 1000;
export const VERCEL_BUILD_TIMEOUT_MS = 15 * 60 * 1000;

/**
 * 토큰은 vercel CLI 가 `VERCEL_TOKEN` 에서 직접 읽는다. 인자로 넘기면 같은 호스트의 `ps` 에 보인다.
 * 토큰이 없으면 CLI 가 브라우저 기기 로그인을 시작하고 사람이 코드를 넣을 때까지 기다린다. 클라우드 세션에서는
 * 그 대기가 곧 멈춤이므로, 프록시가 진짜 토큰을 붙여 주는 환경(`CCR_AGENT_PROXY_ENABLED`)이면 자리표시자를 넣고
 * 아니면 시작 전에 실패로 적는다.
 */
export const vercelEnv = () =>
{
    const token = process.env.VERCEL_TOKEN ?? (process.env.CCR_AGENT_PROXY_ENABLED === "1" ? "proxy" : undefined);

    return {
        ...(token === undefined ? {} : { VERCEL_TOKEN: token }),
        CI: "1",
        VERCEL_TELEMETRY_DISABLED: "1",
        NO_UPDATE_NOTIFIER: "1",
    };
};

export const vercelBuild = (name, project) =>
{
    const env = vercelEnv();

    if (env.VERCEL_TOKEN === undefined)
    {
        return `${name}: VERCEL_TOKEN 이 없음(클라우드가 아니면 토큰을 내보내고, 클라우드면 VERCEL_TOKEN=proxy)`;
    }

    const cwd = join(repoRoot, project.dir);
    const linkDir = join(cwd, ".vercel");
    const [command, ...base] = VERCEL_CLI;

    mkdirSync(linkDir, { recursive: true });
    writeFileSync(join(linkDir, "project.json"), JSON.stringify({ projectId: project.id, orgId: VERCEL_ORG }));

    console.log(`\n── vercel build ${name} ──`);
    const pull = run(command, [...base, "pull", "--yes", "--environment=preview"], {
        cwd,
        env,
        quiet: true,
        timeout: VERCEL_PULL_TIMEOUT_MS,
    });

    if (!pull.ok)
    {
        process.stdout.write(pull.output);

        return `${name}: 프리뷰 env 를 받지 못함(vercel pull${pull.timedOut ? ", 시간 초과" : pull.spawnFailed ? ", npx 를 못 찾음" : ""})`;
    }

    const build = run(command, [...base, "build", "--yes"], { cwd, env, timeout: VERCEL_BUILD_TIMEOUT_MS });

    return build.ok ? null : `${name}: vercel build ${build.timedOut ? "시간 초과" : "실패"}`;
};
