import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

import { E2E_PORT, SAMPLE_APP_PORT, SAMPLE_APP_URL } from "./e2e/ports";

/**
 * e2e 는 프로덕션 빌드 하나를 3801 에 띄우고 그 위에서 돈다.
 *
 * ⚠ chromium 단독이다. 클라우드 개발 환경에는 chromium 만 있다. 설치된 판이 Playwright 가 찾는 판과 다르면
 *    `PLAYWRIGHT_CHROMIUM_PATH` 로 실행 파일을 가리킨다.
 * ⚠ e2e 전에 같은 포트의 개발 서버를 내린다. `reuseExistingServer` 가 개발 서버를 재면 빌드와 다른 것을 잰다.
 * ⚠ 같은 컴퓨터의 다른 작업 트리가 3801 에서 e2e 를 돌리고 있으면 `E2E_PORT` 로 다른 포트를 고른다. 고르지 않으면 그 서버를
 *    다시 써서 이 작업 트리의 빌드가 아닌 것을 잰다. 본보기 앱의 포트도 따라 바뀐다(`e2e/ports.ts`).
 * ⚠ 본보기 앱(`examples/sample-app`)을 함께 띄운다. 설치한 앱의 목록은 포트마다 임시 파일에 두고(`KERNEL_APPS`), 앱이 읽기
 *    API 를 부를 창의 주소를 `OS_PUBLIC_URL` 로 넘긴다.
 */
const PORT = E2E_PORT;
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

    // ⚠ 공유 앱(`sample-todo`)의 동의를 바꿨다 되돌리는 e2e(`app-permissions.spec.ts`)는 나머지가 끝난 뒤 혼자 돈다. 다른 테스트와
    //    함께 돌면 그 사이의 설치 · 되돌리기가 동의를 바꿔, 거둔 권한이 다시 살아나 보인다
    projects: [
        { name: "chromium", use: chromium, testIgnore: /app-permissions\.spec\.ts/ },
        { name: "app-grants", use: chromium, testMatch: /app-permissions\.spec\.ts/, dependencies: ["chromium"] },
    ],

    // ⚠ 커널은 녹취를 재생한다. 사건 사이를 기다리지 않게 속도를 0 으로 둔다. 실물 모델을 부르는 e2e 는 두지 않는다
    webServer: [
        {
            command: "node ../../examples/sample-app/server.mjs",
            url: `${SAMPLE_APP_URL}/health`,
            reuseExistingServer: !process.env.CI,
            timeout: 30_000,
            env: { SAMPLE_APP_PORT: String(SAMPLE_APP_PORT) },
        },
        {
            command: `npm run build && npx next start -p ${PORT}`,
            url: URL,
            reuseExistingServer: !process.env.CI,
            timeout: 180_000,
            // ⚠ 인스턴스의 홈 폴더는 임시 폴더에 둔다. 기본값(~/.os-playground/homes)에 e2e 의 인스턴스가 쌓이지 않게 한다
            env: {
                KERNEL_MODE: "replay",
                KERNEL_REPLAY_SPEED: "0",
                KERNEL_HOMES: join(tmpdir(), "os-playground-e2e", "homes"),
                KERNEL_APPS: join(tmpdir(), "os-playground-e2e", `apps-${PORT}.json`),
                OS_PUBLIC_URL: URL,
            },
        },
    ],
});
