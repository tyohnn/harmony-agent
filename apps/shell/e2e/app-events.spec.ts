import { createHmac } from "node:crypto";

import { expect, test, type APIRequestContext } from "@playwright/test";

import { approveUntilIdle, README, transcript } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 앱 이벤트(8b). 「앱이 먼저 실행하기」를 MCP Events 로 한다: 배포가 본보기 앱의 `card.added` 를 구독하면, 앱 화면이 아닌 곳에서 카드가
 * 생겨도 앱이 서명해 보낸 이벤트가 그 배포의 세션을 연다.
 *
 * ⚠ 본보기 앱을 `todo-events` 라는 번호로 따로 설치한다. 앱 e2e(`apps.spec.ts`)가 같은 서버를 `sample-todo` 로 설치하고 함께 실행되기
 *    때문에, 같은 번호로 다른 권한을 적으면 서로 덮는다.
 * ⚠ 배포의 초기 메시지는 README 테이프(`recordings/readme-fix`)의 첫 메시지이다. 앱 이벤트가 연 세션은 그 테이프로 실행되고 첫 승인에서 기다린다.
 * ⚠ 구독은 테스트의 끝에서 끊는다. 장부(`.sessions/ledger`)는 실행마다 남으므로 끊지 않으면 다음 실행의 카드가 이 배포도 실행한다.
 */
const MANIFEST = {
    id: "todo-events",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    permissions: ["agent.wake"],
};

const sign = (secret: string, id: string, body: string): Record<string, string> =>
{
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");

    return { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` };
};

const subscriptionsOf = async (request: APIRequestContext): Promise<ReadonlyArray<{ readonly name: string; readonly url: string }>> =>
    ((await (await request.get(`${SAMPLE_APP_URL}/subscriptions`)).json()) as { readonly subscriptions: ReadonlyArray<{ readonly name: string; readonly url: string }> }).subscriptions;

test.describe("앱 이벤트", () =>
{
    test("배포가 본보기 앱의 card.added 를 구독하면 카드가 생길 때 그 배포의 세션이 열리고, 틀린 서명은 받지 않으며, 구독을 끊으면 앱도 뗀다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `앱 이벤트 ${stamp}`;

        expect((await request.post("/api/apps", { data: MANIFEST })).status()).toBe(201);

        await page.goto("/agents/new");
        await page.getByRole("button", { name: "빈 에이전트로 시작" }).click();
        await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);

        const path = new URL(page.url()).pathname;

        await page.goto(`${path}/deploy`);
        await page.getByRole("textbox", { name: "배포 이름" }).fill(name);
        await page.getByRole("textbox", { name: "초기 메시지" }).fill(README);
        await page.getByRole("button", { name: "배포 만들기" }).click();
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await page.getByRole("tab", { name: "배포" }).click();

        await page.getByRole("list", { name: "배포" }).getByRole("listitem").filter({ hasText: name }).getByRole("link", { name: name }).click();
        await expect(page).toHaveURL(/\/agents\/deployments\/[0-9a-f-]{36}$/);

        const row = page.getByRole("list", { name: "앱 이벤트" }).locator('[data-app="todo-events"]');

        await row.getByRole("checkbox", { name: /card\.added/ }).click();
        await expect(row.getByRole("button", { name: "구독하기" })).toBeEnabled();
        await row.getByRole("button", { name: "구독하기" }).click();
        await expect(row.getByText("구독 중", { exact: true })).toBeVisible();
        await expect(row.getByRole("checkbox", { name: /card\.added/ })).toBeChecked();
        await expect(row.getByRole("checkbox", { name: /card\.completed/ })).not.toBeChecked();
        await page.screenshot({ path: test.info().outputPath("app-events.png") });

        const detail = (await (await request.get(`/api${path}`)).json()) as { readonly instances: ReadonlyArray<{ readonly id: string; readonly name: string }> };
        const deploymentId = detail.instances.find((instance) => instance.name === name)?.id ?? "";
        const choices = (await (await request.get(`/api/deployments/${deploymentId}/app-events`)).json()) as ReadonlyArray<{ readonly appId: string; readonly subscription?: { readonly callbackUrl: string } }>;
        const callbackUrl = choices.find((choice) => choice.appId === "todo-events")?.subscription?.callbackUrl ?? "";

        expect(callbackUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/apps\/todo-events\/events\/[0-9a-f-]{36}$/);
        expect(await subscriptionsOf(request)).toContainEqual({ id: expect.any(String), name: "card.added", url: callbackUrl });

        const forged = JSON.stringify({ eventId: `forged_${stamp}`, name: "card.added", timestamp: new Date().toISOString(), data: {}, cursor: null });

        expect((await request.post(callbackUrl, { headers: sign(`whsec_${Buffer.alloc(32).toString("base64")}`, `forged_${stamp}`, forged), data: forged })).status()).toBe(401);

        // ⚠ 「우유 사기」로 시작하지 않는 이름이다. 앱 e2e 는 같은 앱 서버의 「우유 사기」 카드를 이름으로 찾는다
        const added = (await (await request.post(`${SAMPLE_APP_URL}/cards`, { data: { title: `달걀 사기 ${stamp}` } })).json()) as { readonly deliveries: ReadonlyArray<{ readonly status: number }> };

        expect(added.deliveries.map((delivery) => delivery.status)).toContain(202);

        await page.getByRole("tab", { name: "실행 기록" }).click();

        const runs = page.getByRole("table", { name: "실행 기록" }).locator("tbody tr");

        await expect(runs).toHaveCount(1);
        await expect(runs.first()).toContainText("앱 이벤트 · 할 일 카드");
        await expect(runs.first()).not.toContainText("card.added");

        await page.getByRole("tab", { name: "구성" }).click();
        await row.getByRole("button", { name: "구독 끊기" }).click();
        await expect(row.getByText("구독 중", { exact: true })).toHaveCount(0);
        expect((await subscriptionsOf(request)).map((subscription) => subscription.url)).not.toContain(callbackUrl);

        await page.getByRole("tab", { name: "실행 기록" }).click();
        await runs.first().getByRole("link", { name: /^sesn_/ }).click();

        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await expect(transcript(page)).toContainText(README);
        await expect(transcript(page)).toContainText("app-event.json");
        await approveUntilIdle(page);
    });
});
