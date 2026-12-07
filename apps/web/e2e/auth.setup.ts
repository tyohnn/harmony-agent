import { expect, test as setup } from "@playwright/test";

import { ME, SEED_PASSWORD, STATE } from "./auth";

/**
 * 모든 e2e 앞에 한 번 「나」로 들어가 세션 쿠키를 상태 파일에 둔다. 다른 프로젝트가 이 상태로 실행된다(`playwright.config.ts`).
 */
setup("시드 계정 「나」로 들어가 세션 쿠키를 둔다", async ({ request }) =>
{
    const response = await request.post("/api/auth/login", { data: { email: ME.email, password: SEED_PASSWORD } });

    expect(response.status()).toBe(200);
    await request.storageState({ path: STATE });
});
