import { defineConfig, devices } from "@playwright/test";

/**
 * e2e 는 프로덕션 빌드 하나를 3801 에 띄우고 그 위에서 돈다.
 *
 * ⚠ chromium 단독이다. 클라우드 개발 환경에는 chromium 만 있다. 설치된 판이 Playwright 가 찾는 판과 다르면
 *    `PLAYWRIGHT_CHROMIUM_PATH` 로 실행 파일을 가리킨다.
 * ⚠ e2e 전에 같은 포트의 개발 서버를 내린다. `reuseExistingServer` 가 개발 서버를 재면 빌드와 다른 것을 잰다.
 */
const PORT = 3801;
const URL = `http://127.0.0.1:${PORT}`;

const chromium = {
    ...devices["Desktop Chrome"],
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH
        ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } }
        : {}),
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

    use: {
        baseURL: URL,
        trace: "on-first-retry",
        screenshot: "only-on-failure",
    },

    projects: [{ name: "chromium", use: chromium }],

    webServer: {
        command: `npm run build && npx next start -p ${PORT}`,
        url: URL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
    },
});
