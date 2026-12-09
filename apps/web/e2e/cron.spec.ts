import { expect, test } from "@playwright/test";

import { E2E_CRON_SECRET } from "./secrets";

/**
 * 배포한 서버의 시계 창구. Vercel Cron 이 매분 `GET /api/cron/tick` 을 `Authorization: Bearer <CRON_SECRET>` 으로 호출한다.
 *
 * ⚠ 메모리의 정리(`compiled`)는 실물 모드에서만 실행되므로 e2e 에서는 늘 0 이다.
 * ⚠ e2e 서버에도 로컬의 30초 시계(`instrumentation.ts`)가 실행되어 이 창구와 함께 실행한다. 누가 먼저 실행을 잡을지 정해지지 않으므로 여기서는
 *    문과 답의 모양만 잰다. 실행한 수와 「두 번 실행하지 않는다」는 시계를 넣어 커널 테스트(`packages/kernel/src/scheduler.test.ts`)가 잰다.
 */
test.describe("시계 창구", () =>
{
    test("비밀이 없거나 틀리면 401 이고, 맞는 Bearer 비밀이면 시계를 한 번 돌려 200 과 실행한 수를 준다", async ({ request }) =>
    {
        const missing = await request.get("/api/cron/tick");
        const wrong = await request.get("/api/cron/tick", { headers: { authorization: `Bearer ${E2E_CRON_SECRET}-wrong` } });
        const bare = await request.get("/api/cron/tick", { headers: { authorization: E2E_CRON_SECRET } });
        const right = await request.get("/api/cron/tick", { headers: { authorization: `Bearer ${E2E_CRON_SECRET}` } });
        const woke = await right.json() as { deployments: number; woke: number; rescanned: number; sessions: number; notes: number; pruned: number };

        expect([missing.status(), wrong.status(), bare.status()]).toEqual([401, 401, 401]);
        expect(await missing.json()).toEqual({ error: "시계를 호출할 비밀이 맞지 않아요." });
        expect(right.status()).toBe(200);
        expect(woke).toEqual({ deployments: expect.any(Number), woke: woke.deployments, rescanned: expect.any(Number), sessions: expect.any(Number), compiled: 0, reviewed: 0, queued: 0, notes: expect.any(Number), pruned: expect.any(Number), tasks: expect.any(Number) });
    });
});
