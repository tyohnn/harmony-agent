import { createHmac } from "node:crypto";

import { expect, test } from "@playwright/test";

import { approveUntilIdle, README, transcript } from "./helpers";

/**
 * 실행하기(8단계). 「앱이 먼저 실행하기」: 사람이 호출하지 않았는데 들어온 웹훅이 배포의 세션을 연다.
 *
 * ⚠ 서명은 보내는 쪽처럼 Standard Webhooks 로 이 테스트가 직접 만든다. 비밀은 배포 탭의 「비밀 보기」에서 읽는다.
 * ⚠ 웹훅이 연 세션은 README 테이프(`recordings/readme-fix`)로 실행되고 첫 승인에서 기다린다. 세션을 열어 「허용」을 눌러야 끝난다.
 * ⚠ 일정이 실행하는 경로는 시계를 넣어야 측정할 수 있으므로 커널 테스트(`packages/kernel/src/wake.test.ts`)가 확인한다.
 */
const sign = (secret: string, id: string, body: string): Record<string, string> =>
{
    const timestamp = String(Math.floor(Date.now() / 1000));
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");

    return { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` };
};

test.describe("실행하기", () =>
{
    test("맞는 서명의 웹훅이 배포를 실행하면 실행 기록에 세션이 서고 재생되며, 틀린 서명과 일시 중지한 배포는 받지 않는다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `실행하기 ${stamp}`;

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

        await page.getByRole("button", { name: "비밀 보기" }).click();
        await expect(page.getByLabel("웹훅 비밀")).toHaveText(/^whsec_/);

        const secret = (await page.getByLabel("웹훅 비밀").textContent()) ?? "";
        const url = (await page.getByLabel("웹훅 주소").textContent()) ?? "";
        const body = JSON.stringify({ event: "push", ref: "main" });

        expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/deployments\/[0-9a-f-]{36}\/hooks$/);
        expect((await request.post(url, { headers: sign(`whsec_${Buffer.alloc(32).toString("base64")}`, `wrong_${stamp}`, body), data: body })).status()).toBe(401);

        await page.getByRole("button", { name: "배포 더 보기" }).click();
        await page.getByRole("menuitem", { name: "일시 중지" }).click();
        await expect(page.getByText("일시 중지됨", { exact: true })).toBeVisible();
        expect((await request.post(url, { headers: sign(secret, `paused_${stamp}`, body), data: body })).status()).toBe(409);
        await page.getByRole("button", { name: "배포 더 보기" }).click();
        await page.getByRole("menuitem", { name: "다시 시작" }).click();
        await expect(page.getByText("일시 중지됨", { exact: true })).toHaveCount(0);

        expect((await request.post(url, { headers: sign(secret, `push_${stamp}`, body), data: body })).status()).toBe(202);
        expect(await (await request.post(url, { headers: sign(secret, `push_${stamp}`, body), data: body })).json()).toEqual({ duplicate: true });

        await page.getByRole("tab", { name: "실행 기록" }).click();

        const runs = page.getByRole("table", { name: "실행 기록" }).locator("tbody tr");

        await expect(runs).toHaveCount(1);
        await expect(runs.first()).toContainText("웹훅");
        await runs.first().getByRole("link", { name: /^sesn_/ }).click();

        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await expect(transcript(page)).toContainText(README);
        await expect(transcript(page)).toContainText("webhook.json");
        await approveUntilIdle(page);
    });
});
