import { expect, test } from "@playwright/test";

/**
 * 세션 하나. 창은 녹취를 재생하는 커널(`KERNEL_MODE=replay`)과 함께 뜬다(`playwright.config.ts`).
 */
const send = async (page: import("@playwright/test").Page, text: string): Promise<void> =>
{
    await page.goto("/sessions");
    await page.getByRole("textbox").fill(text);
    await page.getByRole("textbox").press("ControlOrMeta+Enter");
};

test.describe("세션", () =>
{
    test("녹취가 없는 말을 보내면 세션이 멈추고 실물로 한 번 돌리라고 알린다", async ({ page }) =>
    {
        await send(page, "녹취가 없을 아무 말");

        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await expect(page.getByRole("region", { name: "대화" }).getByText("녹취가 없을 아무 말")).toBeVisible();
        await expect(page.getByRole("alert").filter({ hasText: "이 말의 녹취가 없어요" })).toBeVisible();
        await expect(page.getByText("멈췄어요")).toBeVisible();
    });
});

test.describe("세션 · 녹취 재생", () =>
{
    test("README 의 오타를 고쳐 달라고 하면 읽는 도구는 묻지 않고, 고치는 명령은 승인을 받은 뒤 돌고, 끝나면 비용을 보인다", async ({ page }) =>
    {
        await send(page, "README 의 오타를 고쳐 줘");

        const transcript = page.getByRole("region", { name: "대화" });

        await expect(page.getByText("이 명령을 실행해도 될까요?")).toBeVisible();
        await expect(page.getByText("승인을 기다려요")).toBeVisible();
        await expect(transcript.getByText("List files and show README")).toBeVisible();
        await expect(transcript.getByText("승인 대기")).toHaveCount(1);

        await page.getByRole("button", { name: "승인하고 이어서" }).click();

        await expect(page.getByText("끝났어요")).toBeVisible();
        await expect(page.getByText("이 명령을 실행해도 될까요?")).toHaveCount(0);
        await expect(transcript.getByText("README.md`의 오타를 고쳤습니다.", { exact: false })).toBeVisible();
        await expect(page.getByText(/5턴 · 16\.8초 · \$0\.078/)).toBeVisible();
    });
});
