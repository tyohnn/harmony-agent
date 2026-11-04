import { expect, test } from "@playwright/test";

import { composer, README } from "./helpers";

/**
 * 프로젝트. 코디네이터에게 말하면 스레드가 열리고, 스레드의 소식이 코디네이터의 대화와 스레드 칸에 선다.
 */
test.describe("프로젝트", () =>
{
    test("코디네이터에게 말하면 그 말로 스레드가 열리고, 승인을 기다리면 보고와 「내 답변 대기 중」에 서며, 끝나면 보고가 바뀐다", async ({ page }) =>
    {
        const name = `프로젝트 ${Date.now()}`;

        await page.goto("/projects");
        await page.getByRole("textbox", { name: "새 프로젝트 이름" }).fill(name);
        await page.getByRole("button", { name: "만들기" }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
        await expect(page.getByRole("link", { name })).toBeVisible();

        await composer(page).fill(README);
        await composer(page).press("Enter");

        const threads = page.getByRole("region", { name: "스레드" });
        const coordinator = page.getByLabel("코디네이터");

        await expect(threads.getByText("내 답변 대기 중 · 1")).toBeVisible({ timeout: 15_000 });
        await expect(coordinator.getByText("스레드가 승인을 기다려요", { exact: false })).toBeVisible();

        await coordinator.getByRole("link", { name: `「${README}」` }).click();
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await page.getByRole("button", { name: "허용", exact: true }).click();
        await expect(page.getByText("의 오타를 고쳤습니다", { exact: false })).toBeVisible();

        await page.goBack();
        await expect(coordinator.getByText("스레드가 끝났어요", { exact: false })).toBeVisible({ timeout: 15_000 });
    });
});
