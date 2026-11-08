import { hostOfUrl } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { publicUrl } from "../grants";
import { seedsSample } from "../workspace";
import { runnerBundle, sampleFiles } from "./bundle";
import { inlineHost, type RunnerHost } from "./host";
import { runnerKind } from "./kind";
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
                sample: () => seedsSample(env) ? sampleFiles(config.root) : [],
                prefix: sandboxPrefix(env),
                required: requiredHosts(env),
            });
        }
    }
};

export type { RunnerHost, RunnerLink, RunnerSeat } from "./host";
