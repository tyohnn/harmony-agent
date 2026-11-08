import { spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { hostOfUrl } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { publicUrl } from "../grants";
import { runnerBundle, sampleFiles } from "./bundle";
import { inlineHost, messageQueue, type RunnerHost } from "./host";
import { sandboxHost } from "./sandbox";
import { vercelCredentials, vercelSandboxes } from "./vercel-sandbox";
import { decodeFromRunner, encodeLine, type FromRunner } from "./wire";

/**
 * 로컬 실행기 어댑터(실행 구조 C-1). 차례마다 자식 프로세스 하나를 띄워 `runner/main.ts` 를 돌리고, stdio 의 줄마다 JSON 으로 말한다.
 *
 * ⚠ **실행기는 TS 그대로 `tsx` 로 돈다.** 커널은 빌드하지 않는 패키지이고, 창의 번들 밖에서 저장소의 원본을 읽는다(`config.root`).
 * ⚠ **자식 프로세스의 환경은 서버가 고른 것(`host.ts` 의 `runnerEnv`)과 그 차례의 대리 열쇠다**(C-5). `os` 서버는 열쇠 없이 stdio 의 연결로 잇는다(`link-mcp.ts`). 모델의 진짜 열쇠는 가지 않는다(`KERNEL_TURN_PROXY=off` 만 옛 길로 준다). 명세에는 싣지 않는다.
 * ⚠ 실행기의 stderr 는 서버의 stderr 로 흘린다. stdout 은 연결만 쓴다(`main.ts` 가 `console.log` 를 stderr 로 돌린다).
 * ⚠ 어댑터 고르기(`KERNEL_RUNNER`)는 `runnerHost` 에 있다.
 */
export const RUNNER_ENTRY = join("packages", "kernel", "src", "runner", "main.ts");

/** 연결을 닫은 뒤 실행기가 스스로 나가기를 기다리는 시간 */
const CLOSE_GRACE_MS = 5000;

/** 자식 프로세스로 도는 실행기. `entry` 는 테스트가 가짜 SDK 로 도는 입구를 넣을 때 쓴다 */
export const processHost = (root: string, entry: string = join(root, RUNNER_ENTRY)): RunnerHost => ({
    open: (_seat, env) =>
    {
        const queue = messageQueue<FromRunner>();
        // ⚠ 환경은 받은 것만 준다. 창(Next)의 타입은 `NODE_ENV` 를 늘 있는 칸으로 두므로 지금 프로세스의 값을 함께 싣는다
        const childEnv: NodeJS.ProcessEnv = { ...env, NODE_ENV: process.env.NODE_ENV };
        const child = spawn(process.execPath, ["--import", "tsx", entry], { cwd: root, env: childEnv });
        const lines = createInterface({ input: child.stdout });

        lines.on("line", (line) =>
        {
            const message = decodeFromRunner(line);

            if (message === undefined)
            {
                console.warn(`[kernel] 실행기가 모르는 말을 보냈어요: ${line.slice(0, 200)}`);

                return;
            }

            queue.push(message);
        });
        child.stderr.pipe(process.stderr);
        lines.on("close", queue.end);
        child.on("error", (error: Error) =>
        {
            console.error("[kernel] 실행기를 띄우지 못했어요", error);
            queue.end();
        });
        // ⚠ 서버가 실행기의 입력을 닫은 뒤에 쓰면 EPIPE 가 난다. 끝난 실행기에 보내는 말은 버린다
        child.stdin.on("error", () => undefined);

        return {
            send: (message) =>
            {
                if (child.stdin.writable)
                {
                    child.stdin.write(encodeLine(message));
                }
            },
            received: queue.items,
            // ⚠ 입력을 닫으면 실행기는 차례를 마치고 나간다. 멈춰 서서 나가지 않으면 잠시 뒤에 끝낸다. 서버가 그 타이머 때문에 기다리지 않게 한다
            close: () =>
            {
                child.stdin.end();
                queue.end();

                if (child.exitCode === null && child.signalCode === null)
                {
                    const timer = setTimeout(() => child.kill("SIGTERM"), CLOSE_GRACE_MS);

                    timer.unref();
                    child.once("exit", () => clearTimeout(timer));
                }
            },
        };
    },
});

/** 실행기가 꼭 닿아야 하는 호스트: 서버의 대리 창구(`OS_PUBLIC_URL`)와 드라이브 바이트의 서명한 주소(`SUPABASE_URL`) */
export const requiredHosts = (env: NodeJS.ProcessEnv): ReadonlyArray<string> =>
    [hostOfUrl(publicUrl(env)), hostOfUrl(env.SUPABASE_URL ?? "")].filter((host): host is string => host !== undefined);

/** 샌드박스 이름의 머리. 같은 Vercel 프로젝트를 쓰는 로컬 · 미리 보기 · 프로덕션이 서로의 자리를 켜지 않게 나눈다 */
export const sandboxPrefix = (env: NodeJS.ProcessEnv): string =>
    (env.KERNEL_SANDBOX_PREFIX ?? "") === "" ? `os-${env.VERCEL_ENV ?? "local"}` : (env.KERNEL_SANDBOX_PREFIX ?? "");

export type RunnerKind = "process" | "inline" | "sandbox";

/**
 * 이 서버가 쓸 실행기 어댑터의 종류(`KERNEL_RUNNER`).
 *
 * | `KERNEL_RUNNER` | 어댑터 |
 * |---|---|
 * | `sandbox` | 자리마다의 Vercel Sandbox(C-6). 자리마다 기계를 나눈다 |
 * | `inline` | 같은 프로세스. 테스트와, 샌드박스를 쓸 수 없을 때의 비상구 |
 * | `process` | 차례마다 자식 프로세스 |
 * | 없음 | Vercel 이면 `sandbox`, 그 밖(로컬 개발)이면 `process` |
 *
 * ⚠ Vercel 의 기본이 `inline` 에서 `sandbox` 로 바뀌었다(C-6). 함수 안에서 에이전트의 셸이 돌면 자리 사이를 막지 못한다.
 */
export const runnerKind = (env: NodeJS.ProcessEnv = process.env): RunnerKind =>
{
    switch (env.KERNEL_RUNNER)
    {
        case "sandbox":
        case "inline":
        case "process":
            return env.KERNEL_RUNNER;
        default:
            return env.VERCEL === undefined ? "process" : "sandbox";
    }
};

/** 이 서버의 실행기 어댑터 */
export const runnerHost = (config: Pick<KernelConfig, "root">, env: NodeJS.ProcessEnv = process.env): RunnerHost =>
{
    switch (runnerKind(env))
    {
        case "inline":
            return inlineHost();
        case "process":
            return processHost(config.root);
        case "sandbox":
        {
            const credentials = vercelCredentials(env);

            return sandboxHost({
                api: vercelSandboxes(credentials === undefined ? {} : { credentials }),
                bundle: () => runnerBundle(config.root),
                sample: () => sampleFiles(config.root),
                prefix: sandboxPrefix(env),
                required: requiredHosts(env),
            });
        }
    }
};

export type { RunnerHost, RunnerLink, RunnerSeat } from "./host";
