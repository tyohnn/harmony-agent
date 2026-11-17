/**
 * `skeleton-check.mjs` 가 앱을 실행하는 모듈이다. DB 앞의 늦추는 중계와 `next start` 와 브라우저 경로를 맡는다.
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";

export const freePort = () =>
    new Promise((resolvePort) =>
    {
        const server = net.createServer();

        server.listen(0, "127.0.0.1", () =>
        {
            const { port } = server.address();

            server.close(() => resolvePort(port));
        });
    });

export const portOpen = (port) =>
    new Promise((resolvePort) =>
    {
        const socket = net.connect(port, "127.0.0.1");

        socket.once("connect", () =>
        {
            socket.destroy();
            resolvePort(true);
        });
        socket.once("error", () => resolvePort(false));
    });

/**
 * DB 의 응답을 `delay` 만큼 늦추는 중계. 받은 순서를 지키되 조각마다 따로 기다리지 않고, 도착한 때에서 `delay` 뒤에 보낸다.
 * 앱이 보내는 쪽은 늦추지 않는다
 */
export const startDelayProxy = async (dbPort, delay) =>
{
    const port = await freePort();
    const server = net.createServer((client) =>
    {
        const upstream = net.connect(dbPort, "127.0.0.1");
        let last = 0;

        client.on("data", (chunk) => upstream.write(chunk));
        upstream.on("data", (chunk) =>
        {
            const at = Math.max(Date.now() + delay, last);

            last = at;
            setTimeout(() => client.destroyed || client.write(chunk), at - Date.now());
        });

        const close = () =>
        {
            client.destroy();
            upstream.destroy();
        };

        client.on("error", close);
        upstream.on("error", close);
        client.on("close", close);
        upstream.on("close", () => setTimeout(close, delay + 50));
    });

    await new Promise((resolveListen) => server.listen(port, "127.0.0.1", resolveListen));

    return { port, close: () => server.close() };
};

/**
 * 확장자 없이 호출한 상대 경로(`./e2e/secrets`)를 `.ts` 로 한 번 더 찾는 resolve 훅. Playwright 는 제 로더로 그런 import 를 풀지만
 * node 의 타입 걷기(strip-types)는 풀지 못한다
 */
const EXTENSIONLESS_HOOK = `export async function resolve(specifier, context, next)
{
    try { return await next(specifier, context); }
    catch (error)
    {
        if (specifier.startsWith(".") && !/\\.[cm]?[jt]sx?$/.test(specifier)) { return next(specifier + ".ts", context); }
        throw error;
    }
}`;

/** 그 앱의 e2e 가 로그인하는 서버의 env. `playwright.config.ts` 를 읽어 로컬 계정 문이 열린 서버의 값을 꺼낸다 */
const serverEnvOf = (repoRoot, app) =>
{
    const config = join(repoRoot, app.dir, "playwright.config.ts");
    const script = `
        const { register } = await import("node:module");
        register(${JSON.stringify(`data:text/javascript,${encodeURIComponent(EXTENSIONLESS_HOOK)}`)});
        const config = (await import(${JSON.stringify(config)})).default;
        const servers = [config.webServer].flat().filter(Boolean);
        const open = servers.find((server) => server.env?.ALLOW_LOCAL_ACCOUNTS === "1") ?? servers.at(-1);
        console.log(JSON.stringify(open?.env ?? {}));
    `;
    const result = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script], {
        cwd: join(repoRoot, app.dir),
        encoding: "utf8",
    });

    if (result.status !== 0)
    {
        throw new Error(`${app.dir}/playwright.config.ts 를 읽지 못했습니다\n${result.stderr}`);
    }

    return JSON.parse(result.stdout.trim().split("\n").at(-1));
};

export const startApp = async (repoRoot, app, dbPort, proxyPort) =>
{
    const declared = serverEnvOf(repoRoot, app);
    // 이 저장소의 e2e 는 접속 문자열을 config 에 적지 않고 `DATABASE_URL` 을 물려받는다(pr:check 의 stack.env)
    const env = Object.keys(declared).some((key) => key.endsWith("DATABASE_URL")) || process.env.DATABASE_URL === undefined
        ? declared
        : { ...declared, DATABASE_URL: process.env.DATABASE_URL };
    const dbKey = Object.keys(env).find((key) => key.endsWith("DATABASE_URL"));

    if (dbKey === undefined)
    {
        throw new Error(`${app.dir} 의 e2e env 에 DATABASE_URL 이 없습니다. scripts/db-local.sh 가 찍은 값을 넣어 호출합니다`);
    }

    const serverEnv = {
        ...process.env,
        ...env,
        ALLOW_LOCAL_ACCOUNTS: "1",
        [dbKey]: env[dbKey].replace(`:${dbPort}/`, `:${proxyPort}/`),
    };

    if (!existsSync(join(repoRoot, app.dir, ".next", "BUILD_ID")))
    {
        console.log(`${app.name} 의 빌드가 없어 짓습니다`);

        const build = spawnSync("npm", ["run", "build", "-w", app.name], { cwd: repoRoot, env: serverEnv, stdio: "inherit" });

        if (build.status !== 0)
        {
            throw new Error(`${app.name} 를 짓지 못했습니다`);
        }
    }

    const port = await freePort();
    const child = spawn("npx", ["next", "start", "-p", String(port)], { cwd: join(repoRoot, app.dir), env: serverEnv, stdio: "ignore" });
    const deadline = Date.now() + 60_000;

    while (!(await portOpen(port)))
    {
        if (Date.now() > deadline || child.exitCode !== null)
        {
            child.kill();
            throw new Error(`${app.name} 서버가 서지 않았습니다`);
        }

        await new Promise((resolveWait) => setTimeout(resolveWait, 300));
    }

    return { base: `http://127.0.0.1:${port}`, stop: () => child.kill() };
};

export const chromiumPath = () =>
{
    if (process.env.PLAYWRIGHT_CHROMIUM_PATH || !existsSync("/opt/pw-browsers"))
    {
        return process.env.PLAYWRIGHT_CHROMIUM_PATH;
    }

    const build = readdirSync("/opt/pw-browsers").filter((name) => name.startsWith("chromium-")).sort().pop();
    const candidate = build === undefined ? undefined : `/opt/pw-browsers/${build}/chrome-linux/chrome`;

    return candidate !== undefined && existsSync(candidate) ? candidate : undefined;
};
