import { hostOfUrl } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { publicUrl } from "../grants";
import { runnerBundle, sampleFiles } from "./bundle";
import { inlineHost, type RunnerHost } from "./host";
import { processHost } from "./local";
import { sandboxHost } from "./sandbox";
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
