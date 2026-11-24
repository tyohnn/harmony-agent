import { hostOfUrl } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { publicUrl } from "../grants";
import { seedsSample } from "../workspace";
import { runnerBundle, sampleFiles } from "./bundle";
import { inlineHost, type BrowserHost, type RunnerHost } from "./host";
import { runnerKind } from "./kind";
import { processHost } from "./local";
import { sandboxHost, type SandboxHostOptions } from "./sandbox";
import { sandboxBrowserHost } from "./sandbox-browser";
import { sandboxDesktopHost } from "./sandbox-desktop-host";
import { vercelCredentials, vercelSandboxes } from "./vercel-sandbox";

/**
 * 이 서버의 실행기 어댑터 선택하기(`KERNEL_RUNNER`)와 샌드박스 어댑터의 배선(실행 구조 C-1 · C-6).
 */
/** 실행기가 꼭 닿아야 하는 호스트: 서버의 대리 창구(`OS_PUBLIC_URL`)와 드라이브 바이트의 서명한 주소(`SUPABASE_URL`) */
export const requiredHosts = (env: NodeJS.ProcessEnv): ReadonlyArray<string> =>
    [hostOfUrl(publicUrl(env)), hostOfUrl(env.SUPABASE_URL ?? "")].filter((host): host is string => host !== undefined);

/** 샌드박스 이름의 머리. 같은 Vercel 프로젝트를 쓰는 로컬 · 미리 보기 · 프로덕션이 서로의 자리를 켜지 않게 나눈다 */
export const sandboxPrefix = (env: NodeJS.ProcessEnv): string =>
    (env.KERNEL_SANDBOX_PREFIX ?? "") === "" ? `os-${env.VERCEL_ENV ?? "local"}` : (env.KERNEL_SANDBOX_PREFIX ?? "");

/**
 * 샌드박스를 세울 지역. 기본은 서울(`icn1`)이고 `KERNEL_SANDBOX_REGION` 으로 바꾼다. 함수(`apps/shell/vercel.json` 의 `regions`)와 DB(Supabase,
 * ap-northeast-2)가 서울이라, 실행기와 서버가 턴 내내 주고받는 말과 사람이 보는 브라우저 스트림이 바다를 건너지 않게 한다.
 * ⚠ 이미 세운 자리의 샌드박스는 만든 지역에 남는다. 스냅숏은 지역을 넘지 못해, 지역을 바꾸면 새로 세우는 자리부터 옮겨 간다.
 */
export const sandboxRegion = (env: NodeJS.ProcessEnv): string =>
    (env.KERNEL_SANDBOX_REGION ?? "") === "" ? "icn1" : (env.KERNEL_SANDBOX_REGION ?? "");

/**
 * 고정 주소의 브라우저(13b). `KERNEL_BROWSER_STREAM_URL` 이 있으면 어느 자리든 그 스트림을 돌려준다. e2e 가 가짜 스트림을 세워 창의 사이드 패널을 재고,
 * 로컬 개발이 제 기계의 agent-browser 스트림(`ws://127.0.0.1:9223`)을 볼 때 쓴다. 키는 확인하지 않으므로 샌드박스 밖에서만 쓴다.
 */
const fixedBrowserHost = (url: string): BrowserHost => ({ open: async () => ({ kind: "ready", url }) });

/** 이 서버의 브라우저 어댑터(13b). 샌드박스 어댑터는 자리의 샌드박스에 띄우고, 그 밖에는 Vercel 이 아닌 곳에서 고정 주소가 있을 때만 있다 */
const browserHostOf = (sandbox: SandboxHostOptions | undefined, env: NodeJS.ProcessEnv): BrowserHost | undefined =>
{
    if (sandbox !== undefined)
    {
        return sandboxBrowserHost(sandbox);
    }

    // ⚠ 고정 주소는 키를 확인하지 않고 어느 조직 · 자리에나 같은 스트림을 준다. 샌드박스 어댑터와 Vercel 에서는 읽지 않는다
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
                api: vercelSandboxes({ region: sandboxRegion(env), ...(credentials === undefined ? {} : { credentials }) }),
                bundle: () => runnerBundle(config.root),
                sample: () => seedsSample(env) ? sampleFiles(config.root) : [],
                prefix: sandboxPrefix(env),
                required: requiredHosts(env),
            };

            return { ...withBrowser(sandboxHost(options), browserHostOf(options, env)), desktop: sandboxDesktopHost(options) };
        }
    }
};

export type { BrowserEndpoint, BrowserHost, BrowserOpenRequest, BrowserViewer, DesktopEndpoint, DesktopHost, DesktopViewer, RunnerHost, RunnerLink, RunnerSeat } from "./host";
