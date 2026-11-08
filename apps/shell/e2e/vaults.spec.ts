import { expect, test } from "@playwright/test";

/**
 * 자격 증명 금고. 금고를 만들고 곧바로 첫 자격 증명을 넣고, 상세의 표에 서는 것과 값이 화면 어디에도 돌아오지 않는 것을 본 뒤 금고를 보관한다.
 *
 * ⚠ 이름에 시각을 붙인다. 장부는 e2e 실행마다 쌓이므로 다른 테스트 · 지난 실행의 금고와 섞이지 않게 한다.
 */
test.describe("자격 증명 금고", () =>
{
    test("금고를 만들면 첫 자격 증명 창이 이어서 뜨고, 넣은 토큰은 표에 종류만 서며 어디에도 다시 보이지 않고, 보관하면 읽기만 한다", async ({ page }) =>
    {
        const stamp = Date.now();
        const vault = `운영 금고 ${stamp}`;
        const secret = `sk-test-${stamp}-secret`;

        await page.goto("/agents/vaults");
        await page.getByRole("button", { name: "금고 만들기" }).first().click();
        await page.getByRole("textbox", { name: "이름" }).fill(vault);
        await page.getByRole("button", { name: "만들기" }).click();

        await expect(page.getByRole("heading", { name: "첫 자격 증명 넣기" })).toBeVisible();
        await page.locator("#credential-type").selectOption({ label: "Bearer 토큰" });
        await page.locator("#credential-name").fill("노션");
        await page.getByLabel("MCP 서버").fill("https://mcp.example.com/mcp");
        await page.getByLabel("토큰").fill(secret);
        await page.getByRole("button", { name: "넣기" }).click();

        await page.getByRole("link", { name: vault }).click();
        await expect(page).toHaveURL(/\/agents\/vaults\/[0-9a-f-]{36}$/);

        const row = page.getByRole("row", { name: /노션/ });

        await expect(row).toContainText("Bearer 토큰");
        await expect(page.locator("body")).not.toContainText(secret);

        await page.getByRole("button", { name: "더 보기", exact: true }).click();
        await page.getByRole("menuitem", { name: "보관하기" }).click();
        await page.getByRole("button", { name: "보관하기" }).click();
        await expect(page.getByText("보관됨").first()).toBeVisible();
        await expect(page.getByRole("button", { name: "자격 증명 넣기" })).toHaveCount(0);
    });
});
