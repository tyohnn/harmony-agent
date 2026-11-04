import { expect, test } from "@playwright/test";

/**
 * 스모크. 창이 뜨고 셸과 첫 화면이 서는지를 잰다.
 */
test.describe("창", () =>
{
    test("뿌리 주소로 오면 세션 화면으로 가고 셸이 선다", async ({ page }) =>
    {
        await page.goto("/");

        await expect(page).toHaveURL(/\/sessions$/);
        await expect(page.getByRole("link", { name: "세션" }).and(page.locator("[href]"))).toHaveAttribute("href", "/sessions");
        await expect(page.getByRole("navigation", { name: "현재 위치" })).toContainText("세션");
        await expect(page.getByText("아직 세션이 없어요")).toBeVisible();
    });
});
