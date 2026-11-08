import { hostOfUrl } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { publicUrl } from "../grants";
import { runnerBundle, sampleFiles } from "./bundle";
import { inlineHost, type BrowserHost, type RunnerHost } from "./host";
import { processHost } from "./local";
import { sandboxHost, type SandboxHostOptions } from "./sandbox";
import { sandboxBrowserHost } from "./sandbox-browser";
import { vercelCredentials, vercelSandboxes } from "./vercel-sandbox";

/**
 * 이 서버의 실행기 어댑터 고르기(`KERNEL_RUNNER`)와 샌드박스 어댑터의 배선(실행 구조 C-1 · C-6).
 */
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

/**
 * 고정 주소의 브라우저(13b). `KERNEL_BROWSER_STREAM_URL` 이 있으면 어느 자리든 그 스트림을 돌려준다. e2e 가 가짜 스트림을 세워 창의 곁칸을 재고,
 * 로컬 개발이 제 기계의 agent-browser 스트림(`ws://127.0.0.1:9223`)을 볼 때 쓴다. 열쇠는 확인하지 않으므로 샌드박스 밖에서만 쓴다.
 */
const fixedBrowserHost = (url: string): BrowserHost => ({ open: async () => ({ kind: "ready", url }) });

/** 이 서버의 브라우저 어댑터(13b). 샌드박스 어댑터는 자리의 샌드박스에 띄우고, 그 밖에는 Vercel 이 아닌 곳에서 고정 주소가 있을 때만 있다 */
const browserHostOf = (sandbox: SandboxHostOptions | undefined, env: NodeJS.ProcessEnv): BrowserHost | undefined =>
{
    if (sandbox !== undefined)
    {
        return sandboxBrowserHost(sandbox);
    }

    // ⚠ 고정 주소는 열쇠를 확인하지 않고 어느 조직 · 자리에나 같은 스트림을 준다. 샌드박스 어댑터와 Vercel 에서는 읽지 않는다
    const fixed = env.VERCEL === undefined ? (env.KERNEL_BROWSER_STREAM_URL ?? "") : "";

    return fixed === "" ? undefined : fixedBrowserHost(fixed);
};

const withBrowser = (host: RunnerHost, browser: BrowserHost | undefined): RunnerHost => (browser === undefined ? host : { ...host, browser });

/** 이 서버의 실행기 어댑터 */
export const runnerHost = (config: Pick<KernelConfig, "root">, env: NodeJS.ProcessEnv = process.env): RunnerHost =>
{
    switch (runnerKind(env))
    {
        case "inline":
            return withBrowser(inlineHost(), browserHostOf(undefined, env));
        case "process":
            return withBrowser(processHost(config.root), browserHostOf(undefined, env));
        case "sandbox":
        {
            const credentials = vercelCredentials(env);
            const options: SandboxHostOptions = {
                api: vercelSandboxes(credentials === undefined ? {} : { credentials }),
                bundle: () => runnerBundle(config.root),
                sample: () => sampleFiles(config.root),
                prefix: sandboxPrefix(env),
                required: requiredHosts(env),
            };

            return withBrowser(sandboxHost(options), browserHostOf(options, env));
        }
    }
};

export type { BrowserEndpoint, BrowserHost, BrowserOpenRequest, BrowserViewer, RunnerHost, RunnerLink, RunnerSeat } from "./host";
