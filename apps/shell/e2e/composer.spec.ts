import { expect, test } from "@playwright/test";

import { approveAll, BUSY, composer, idle, README, REMOVE, REMOVE_FOLLOW_UP, say, send, transcript } from "./helpers";

/**
 * 도는 동안의 입력칸. 대기열 · 지금 보내기 · 멈춤, 그리고 답글(발췌).
 */
test.describe("입력칸", () =>
{
    test("도는 동안에는 안내가 바뀌고 멈춤 단추가 서며, 멈추면 승인 카드가 거두어지고 「멈췄어요」가 선다", async ({ page }) =>
    {
        await send(page, README);
        await expect(page.locator('[data-slot="approval"]')).toBeVisible();
        await expect(composer(page)).toHaveAttribute("placeholder", BUSY);

        await page.getByRole("button", { name: "멈추기" }).click();

        await expect(transcript(page).getByText("멈췄어요")).toBeVisible();
        await expect(page.locator('[data-slot="approval"]')).toHaveCount(0);
        await idle(page);
    });

    test("도는 동안 보낸 말은 대기열에 섰다가, 그 차례가 끝나면 다음 차례로 나간다", async ({ page }) =>
    {
        await send(page, REMOVE);
        await expect(page.locator('[data-slot="approval"]')).toBeVisible();

        await say(page, REMOVE_FOLLOW_UP);

        const queued = page.locator('[data-slot="queued"]');

        await expect(queued).toContainText(REMOVE_FOLLOW_UP);
        await expect(queued).toContainText("대기 중");

        await approveAll(page, 3);

        await expect(queued).toHaveCount(0);
        await expect(transcript(page).getByText("README에는 이미 앞 단계에서 넣어 두었어요", { exact: false })).toBeVisible();
    });

    test("대기열의 말을 「지금 보내기」 하면 도는 차례를 멈추고 그 말을 바로 보낸다", async ({ page }) =>
    {
        await send(page, REMOVE);
        await expect(page.locator('[data-slot="approval"]')).toBeVisible();
        await say(page, REMOVE_FOLLOW_UP);

        await page.getByRole("button", { name: "지금 보내기" }).click();

        await expect(transcript(page).getByText("멈췄어요")).toBeVisible();
        await expect(transcript(page).getByText("README에는 이미 앞 단계에서 넣어 두었어요", { exact: false })).toBeVisible();
        await idle(page);
    });

    test("대기열에서 뺀 말은 나가지 않는다", async ({ page }) =>
    {
        await send(page, README);
        await expect(page.locator('[data-slot="approval"]')).toBeVisible();
        await say(page, "보내지 않을 말");

        await page.getByRole("button", { name: "대기열에서 빼기" }).click();
        await expect(page.locator('[data-slot="queued"]')).toHaveCount(0);

        await approveAll(page, 1);
        await expect(transcript(page).getByText("보내지 않을 말")).toHaveCount(0);
    });

    test("답의 글을 골라 「답글」을 누르면 입력칸에 발췌로 붙고, 뺄 수 있다", async ({ page }) =>
    {
        await send(page, README);
        await approveAll(page, 1);

        const paragraph = transcript(page).locator('[data-slot="markdown"] p').last();

        await paragraph.selectText();
        await paragraph.dispatchEvent("mouseup");
        await page.getByRole("button", { name: "답글" }).click();

        const excerpt = page.locator('[data-slot="composer"] [data-slot="excerpt"]');

        await expect(excerpt).toContainText("발췌");
        await expect(excerpt).toContainText("커밋");

        await page.getByRole("button", { name: "발췌 빼기" }).click();
        await expect(excerpt).toHaveCount(0);
    });
});
