import { expect, test } from "@playwright/test";

/**
 * 스모크. 창이 뜨고 셸과 새 세션의 입력칸이 서는지를 잰다.
 */
test.describe("창", () =>
{
    test("뿌리 주소로 오면 새 세션 화면으로 가고 셸과 입력칸이 선다", async ({ page }) =>
    {
        await page.goto("/");

        await expect(page).toHaveURL(/\/sessions$/);
        await expect(page.getByRole("link", { name: "세션" })).toHaveAttribute("href", "/sessions");
        await expect(page.getByText("새 세션", { exact: true })).toBeVisible();
        await expect(page.getByRole("textbox")).toBeVisible();
    });
});
