import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

import { STATE } from "./e2e/auth";
import { CONSOLE_PORT, CONSOLE_URL, SAMPLE_APP_PORT, SAMPLE_APP_URL, SHELL_PORT, SHELL_URL } from "./e2e/ports";
import { E2E_AUTH_SECRET, E2E_CRON_SECRET } from "./e2e/secrets";

/**
 * 콘솔 e2e. 콘솔(3831)과 셸(3832)과 본보기 앱(3850)을 함께 실행한다. 개발자가 콘솔에서 앱을 내면 사람이 셸의 스토어에서 설치하는 경로를 한 번에 확인한다.
 *
 * ⚠ 둘 다 프로덕션 빌드다. 콘솔은 셸의 주소를, 셸은 콘솔의 주소를 빌드할 때 읽는다(`NEXT_PUBLIC_SHELL_URL` · `NEXT_PUBLIC_CONSOLE_URL`).
 * ⚠ 셸의 e2e 도 셸을 빌드한다. 두 e2e 를 함께 실행하면 같은 `.next` 를 서로 덮으므로 하나씩 실행한다.
 * ⚠ 두 서버는 같은 DB(`.sessions/ledger`)와 같은 `AUTH_SECRET` 을 쓴다. 그래야 콘솔에서 들어간 쿠키가 셸에서도 통하고 콘솔에서 낸 앱이 셸에 선다.
 * ⚠ 심사자는 시드 계정 「나」다(`OS_REVIEWERS`). 커널은 녹화를 재생하고 실물 모델은 호출하지 않는다.
 */
const E2E_VAULT_KEY = "ZTJlLW9ubHktdmF1bHQta2V5LW5vdC1hLXNlY3JldCE=";
const E2E_REVIEWER = "00000000-0000-4000-8000-000000000101";

const chromium = {
    ...devices["Desktop Chrome"],
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } } : {}),
};

const SERVER_ENV = {
    KERNEL_MODE: "replay",
    KERNEL_REPLAY_SPEED: "0",
    KERNEL_HOMES: join(tmpdir(), "os-playground-e2e", "homes"),
    KERNEL_VAULT_KEY: E2E_VAULT_KEY,
    KERNEL_SCHEDULER: "off",
    CRON_SECRET: E2E_CRON_SECRET,
    AUTH_ADAPTER: "local",
    AUTH_SECRET: E2E_AUTH_SECRET,
    OS_REVIEWERS: E2E_REVIEWER,
    // ⚠ 평가는 모델을 호출하지 않는 시험 실행기로 실행된다(7d-4). 기대한 도구를 본보기 앱에 빈 입력으로 직접 호출한다
    KERNEL_EVAL_RUNNER: "scripted",
    NEXT_PUBLIC_SHELL_URL: SHELL_URL,
    NEXT_PUBLIC_CONSOLE_URL: CONSOLE_URL,
};

export default defineConfig({
    testDir: "./e2e",
    timeout: 60_000,
    expect: { timeout: 15_000 },
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: process.env.CI ? 1 : undefined,
    reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],

    use: { baseURL: CONSOLE_URL, trace: "on-first-retry", screenshot: "only-on-failure" },

    projects: [
        { name: "setup", testMatch: /auth\.setup\.ts/ },
        { name: "chromium", use: { ...chromium, storageState: STATE }, dependencies: ["setup"] },
    ],

    webServer: [
        {
            command: "node ../../examples/sample-app/server.mjs",
            url: `${SAMPLE_APP_URL}/health`,
            reuseExistingServer: !process.env.CI,
            timeout: 30_000,
            env: { SAMPLE_APP_PORT: String(SAMPLE_APP_PORT) },
        },
        {
            command: `cd ../shell && npm run build && npx next start -p ${SHELL_PORT}`,
            url: SHELL_URL,
            reuseExistingServer: !process.env.CI,
            timeout: 240_000,
            // ⚠ 셸의 프로덕션 빌드는 적어야 로컬 바이트 저장소(.sessions/bytes)를 켠다
            env: { ...SERVER_ENV, OS_PUBLIC_URL: SHELL_URL, DRIVE_BYTES: "local" },
        },
        {
            command: `npm run build && npx next start -p ${CONSOLE_PORT}`,
            url: `${CONSOLE_URL}/login`,
            reuseExistingServer: !process.env.CI,
            timeout: 240_000,
            // ⚠ 커넥터의 OAuth 연결(B2)이 인가 서버에 적는 콜백은 콘솔의 주소다
            env: { ...SERVER_ENV, OS_CONSOLE_URL: CONSOLE_URL },
        },
    ],
});
