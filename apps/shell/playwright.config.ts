import { generateKeyPairSync } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

import { STATE } from "./e2e/auth";
import { BROWSER_STREAM_PORT, BROWSER_STREAM_URL, E2E_PORT, FAKE_GITHUB_INSTALLATION, FAKE_GITHUB_PORT, FAKE_GITHUB_URL, SAMPLE_APP_PORT, SAMPLE_APP_URL } from "./e2e/ports";
import { E2E_AUTH_SECRET, E2E_CRON_SECRET } from "./e2e/secrets";

/**
 * e2e 는 프로덕션 빌드 하나를 3801 에 띄우고 그 위에서 실행된다.
 *
 * ⚠ chromium 단독이다. 클라우드 개발 환경에는 chromium 만 있다. 설치된 버전이 Playwright 가 찾는 버전과 다르면
 *    `PLAYWRIGHT_CHROMIUM_PATH` 로 실행 파일을 가리킨다.
 * ⚠ e2e 전에 같은 포트의 개발 서버를 내린다. `reuseExistingServer` 가 개발 서버를 재면 빌드와 다른 것을 잰다.
 * ⚠ 같은 컴퓨터의 다른 작업 트리가 3801 에서 e2e 를 실행하고 있으면 `E2E_PORT` 로 다른 포트를 선택한다. 선택하지 않으면 그 서버를
 *    다시 써서 이 작업 트리의 빌드가 아닌 것을 잰다. 본보기 앱의 포트도 따라 바뀐다(`e2e/ports.ts`).
 * ⚠ 본보기 앱(`examples/sample-app`)을 함께 띄운다. 앱이 읽기 API 를 호출할 창의 주소를 `OS_PUBLIC_URL` 로 넘긴다. 설치한 앱은 세션 · 고용한 에이전트와
 *    같이 이 작업 트리의 DB(`.sessions/ledger`)에 쌓인다. 앱을 쓰는 e2e 는 그 앱을 먼저 다시 설치한다.
 * ⚠ 프로덕션 빌드는 금고의 키가 없으면 금고를 닫는다(7b-2). e2e 만 쓰는 고정 키를 `KERNEL_VAULT_KEY` 로 넘긴다.
 * ⚠ 시계 창구(`/api/cron/tick`)는 `CRON_SECRET` 이 없으면 늘 거절한다. e2e 만 쓰는 값을 넘긴다(`e2e/secrets.ts`).
 * ⚠ 프로덕션 빌드는 서명 키(`KERNEL_ASSERTION_KEY`)가 없으면 에이전트의 증서를 서명하지 않는다(2026-11-06). e2e 를 띄울 때마다 새 키를 지어 넘긴다.
 *    저장소에 비밀 키를 두지 않으려고 고정값으로 두지 않는다. 본보기 앱은 그 공개 키를 창의 `/oauth/jwks.json` 에서 가져간다.
 * ⚠ 가짜 브라우저 스트림(`e2e/browser-stream.mjs`)을 함께 띄우고 커널이 그 주소를 자리의 브라우저로 돌려주게 한다(13b).
 * ⚠ 깃허브 앱은 가짜 깃허브(`packages/kernel/src/testing/fake-github-server.ts`)를 가리킨다(2026-11-08). 앱의 키 쌍을 띄울 때마다 지어 비밀 키는 창에,
 *    공개 키는 가짜 깃허브에 넘긴다. 진짜 깃허브는 호출하지 않는다. 그래서 가짜 깃허브는 지난 실행의 것을 다시 쓰지 않는다(`reuseExistingServer: false`).
 *    남은 서버는 지난 키를 들어 창의 앱 JWT 를 거절하고 저장소 목록이 빈다(2026-11-23). 그 포트에 서버가 남아 있으면 Playwright 가 시작하지 않고 알린다.
 * ⚠ 앱 스토어의 심사자(`OS_REVIEWERS`)는 시드 계정 「나」다(7c-3). 프로덕션 빌드는 심사자를 정하지 않으면 아무도 심사하지 못한다.
 * ⚠ **로그인한 상태로 실행된다(12단계).** 프로덕션 빌드는 로컬 어댑터를 `AUTH_ADAPTER=local` 과 `AUTH_SECRET` 이 있을 때만 켠다. 맨 앞의 `setup`
 *    프로젝트가 시드 계정 「나」로 들어가 상태 파일(`e2e/auth.ts` 의 `STATE`)을 두고, 나머지 프로젝트가 그 상태로 실행된다.
 */
const PORT = E2E_PORT;
/** e2e 만 쓰는 금고의 키(32바이트). 실제 키가 아니다 */
const E2E_VAULT_KEY = "ZTJlLW9ubHktdmF1bHQta2V5LW5vdC1hLXNlY3JldCE=";
const URL = `http://127.0.0.1:${PORT}`;
/** e2e 를 띄울 때마다 짓는 서명 키(P-256, PEM 을 base64 로) */
const E2E_ASSERTION_KEY = Buffer.from(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString(), "utf8").toString("base64");
/** e2e 를 띄울 때마다 짓는 깃허브 앱의 키 쌍(RSA, PEM) */
const E2E_GITHUB_KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 });
const E2E_GITHUB_PRIVATE_KEY = E2E_GITHUB_KEYS.privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const E2E_GITHUB_PUBLIC_KEY = Buffer.from(E2E_GITHUB_KEYS.publicKey.export({ type: "spki", format: "pem" }).toString(), "utf8").toString("base64");
/** 시드 계정 「나」의 번호(`packages/kernel/src/config.ts` 의 `LOCAL_USER`) */
const E2E_REVIEWER = "00000000-0000-4000-8000-000000000101";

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

    // ⚠ 공유 앱(`sample-todo`)의 동의를 바꿨다 되돌리는 e2e(`app-permissions.spec.ts`)는 나머지가 끝난 뒤 혼자 실행된다. 다른 테스트와
    //    함께 실행되면 그 사이의 설치 · 되돌리기가 동의를 바꿔, 거둔 권한이 다시 살아나 보인다
    // ⚠ OAuth e2e(`app-oauth.spec.ts`)는 같은 번호를 지켜지는 자리로 다시 설치한다. 그 번호를 쓰는 다른 e2e 와 겹치지 않게 맨 끝에 혼자 실행된다
    projects: [
        { name: "setup", testMatch: /auth\.setup\.ts/ },
        { name: "chromium", use: { ...chromium, storageState: STATE }, testIgnore: /app-(permissions|oauth)\.spec\.ts/, dependencies: ["setup"] },
        { name: "app-grants", use: { ...chromium, storageState: STATE }, testMatch: /app-permissions\.spec\.ts/, dependencies: ["chromium"] },
        { name: "oauth", use: { ...chromium, storageState: STATE }, testMatch: /app-oauth\.spec\.ts/, dependencies: ["app-grants"] },
    ],

    // ⚠ 커널은 녹화를 재생한다. 이벤트 사이를 기다리지 않게 속도를 0 으로 둔다. 실물 모델을 호출하는 e2e 는 두지 않는다
    webServer: [
        {
            command: "node ../../examples/sample-app/server.mjs",
            url: `${SAMPLE_APP_URL}/health`,
            reuseExistingServer: !process.env.CI,
            timeout: 30_000,
            env: { SAMPLE_APP_PORT: String(SAMPLE_APP_PORT) },
        },
        {
            command: "node e2e/browser-stream.mjs",
            url: `${BROWSER_STREAM_URL}/health`,
            reuseExistingServer: !process.env.CI,
            timeout: 30_000,
            env: { E2E_BROWSER_STREAM_PORT: String(BROWSER_STREAM_PORT) },
        },
        {
            command: "npx tsx ../../packages/kernel/src/testing/fake-github-server.ts",
            url: `${FAKE_GITHUB_URL}/health`,
            // ⚠ 키 쌍을 실행마다 지으므로 지난 실행의 서버를 다시 쓰면 키가 어긋난다
            reuseExistingServer: false,
            timeout: 30_000,
            env: { FAKE_GITHUB_PORT: String(FAKE_GITHUB_PORT), FAKE_GITHUB_CALLBACK: `${URL}/api/github/callback`, FAKE_GITHUB_INSTALLATION: String(FAKE_GITHUB_INSTALLATION), FAKE_GITHUB_PUBLIC_KEY: E2E_GITHUB_PUBLIC_KEY },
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
                // ⚠ 매니페스트로 본보기 앱을 세우는 시험 문(POST /api/apps)을 연다. 운영에는 적지 않는다
                OS_MANIFEST_INSTALL: "on",
                KERNEL_HOMES: join(tmpdir(), "os-playground-e2e", "homes"),
                OS_PUBLIC_URL: URL,
                KERNEL_VAULT_KEY: E2E_VAULT_KEY,
                KERNEL_ASSERTION_KEY: E2E_ASSERTION_KEY,
                CRON_SECRET: E2E_CRON_SECRET,
                AUTH_ADAPTER: "local",
                AUTH_SECRET: E2E_AUTH_SECRET,
                // ⚠ 심사자는 플랫폼의 역할이다(7c-3). e2e 는 시드 계정 「나」가 앱을 내고 심사도 한다
                OS_REVIEWERS: E2E_REVIEWER,
                // ⚠ 프로덕션 빌드는 적어야 로컬 바이트 저장소(.sessions/bytes)를 켠다
                DRIVE_BYTES: "local",
                // ⚠ 자리의 브라우저(13b)는 가짜 스트림을 비춘다. 키는 확인하지 않는 자리라 e2e 와 로컬에서만 쓴다
                KERNEL_BROWSER_STREAM_URL: BROWSER_STREAM_URL.replace(/^http/u, "ws"),
                KERNEL_GITHUB_APP_ID: "424242",
                KERNEL_GITHUB_APP_PRIVATE_KEY: E2E_GITHUB_PRIVATE_KEY,
                KERNEL_GITHUB_APP_SLUG: "os-playground-e2e",
                KERNEL_GITHUB_APP_CLIENT_ID: "Iv1.e2e",
                KERNEL_GITHUB_APP_CLIENT_SECRET: "client-secret",
                KERNEL_GITHUB_APP_WEBHOOK_SECRET: "e2e-webhook-secret",
                KERNEL_GITHUB_API: FAKE_GITHUB_URL,
                KERNEL_GITHUB_WEB: FAKE_GITHUB_URL,
            },
        },
    ],
});
