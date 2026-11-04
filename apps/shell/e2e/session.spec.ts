import { expect, test, type Page } from "@playwright/test";

/**
 * 세션. 창은 녹취를 재생하는 커널(`KERNEL_MODE=replay`)과 함께 뜬다(`playwright.config.ts`).
 *
 * ⚠ 단언한 수치와 글은 `recordings/` 의 실물 녹취에서 왔다. 녹취를 다시 뜨면 새 녹취에 맞춰 고친다.
 */
const send = async (page: Page, text: string): Promise<void> =>
{
    await page.goto("/sessions");
    await page.getByRole("textbox").fill(text);
    await page.getByRole("textbox").press("ControlOrMeta+Enter");
    await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
};

const followUp = async (page: Page, text: string): Promise<void> =>
{
    const box = page.getByPlaceholder("이어서 말하기");

    await expect(box).toBeEnabled();
    await box.fill(text);
    await box.press("ControlOrMeta+Enter");
};

/** 승인 카드가 서는 대로 승인하고, 세션이 끝날 때까지 기다린다 */
const approveAll = async (page: Page, count: number): Promise<void> =>
{
    for (let index = 0; index < count; index += 1)
    {
        await page.getByRole("button", { name: "승인하고 이어서" }).click();
    }

    await expect(page.getByText("끝났어요")).toBeVisible();
};

const transcript = (page: Page) => page.getByRole("region", { name: "대화" });

test.describe("세션", () =>
{
    test("녹취가 없는 말을 보내면 세션이 멈추고 실물로 한 번 돌리라고 알린다", async ({ page }) =>
    {
        await send(page, "녹취가 없을 아무 말");

        await expect(transcript(page).getByText("녹취가 없을 아무 말")).toBeVisible();
        await expect(page.getByRole("alert").filter({ hasText: "이 말의 녹취가 없어요" })).toBeVisible();
        await expect(page.getByText("멈췄어요")).toBeVisible();
    });

    test("README 의 오타를 고쳐 달라고 하면 읽는 도구는 묻지 않고, 고치는 명령은 승인을 받은 뒤 돌고, 끝나면 비용을 보인다", async ({ page }) =>
    {
        await send(page, "README 의 오타를 고쳐 줘");

        await expect(page.getByText("이 명령을 실행해도 될까요?")).toBeVisible();
        await expect(page.getByText("승인을 기다려요")).toBeVisible();
        await expect(transcript(page).getByText("List files and show README")).toBeVisible();
        await expect(transcript(page).getByText("승인 대기")).toHaveCount(1);

        await approveAll(page, 1);

        await expect(page.getByText("이 명령을 실행해도 될까요?")).toHaveCount(0);
        await expect(transcript(page).getByText("README.md`의 오타를 고쳤습니다.", { exact: false })).toBeVisible();
        await expect(page.getByText(/5턴 · 16\.8초 · \$0\.078/)).toBeVisible();
    });

    test("끝난 세션에 이어 말하면 같은 세션이 다시 돌고, 지난 차례를 기억한 답이 온다", async ({ page }) =>
    {
        await send(page, "할 일을 지우는 remove 명령을 더해 줘");
        await approveAll(page, 3);
        await expect(transcript(page).getByText("`remove <번호>` 명령을 추가했어요.", { exact: false })).toBeVisible();

        await followUp(page, "README 에도 그 명령을 적어 줘");

        await expect(page.getByText("끝났어요")).toBeVisible();
        await expect(transcript(page).getByText("README에는 이미 앞 단계에서 넣어 두었어요.", { exact: false })).toBeVisible();
        await expect(transcript(page).locator('[data-slot="bubble-content"]')).toHaveCount(2);
    });

    test("녹취와 다른 말로 이어 말하면 그 차례만 멈추고 녹취의 말을 알린다", async ({ page }) =>
    {
        await send(page, "README 의 오타를 고쳐 줘");
        await approveAll(page, 1);

        await followUp(page, "녹취에 없는 다음 말");

        await expect(page.getByRole("alert").filter({ hasText: "녹취가 여기서 끝나요" })).toBeVisible();
        await expect(page.getByPlaceholder("이어서 말하기")).toBeEnabled();
    });

    test("새로 고쳐도 지난 대화가 돌아오고, 사이드바의 지난 세션에 선다", async ({ page }) =>
    {
        await send(page, "README 의 오타를 고쳐 줘");
        await approveAll(page, 1);

        const url = page.url();

        await page.reload();

        await expect(transcript(page).getByText("README.md`의 오타를 고쳤습니다.", { exact: false })).toBeVisible();
        await expect(page.getByText("끝났어요")).toBeVisible();
        await expect(page.locator(`a[href="${new URL(url).pathname}"]`)).toBeVisible();
    });

    test("사건 곁칸을 열면 오간 사건과 훅이 시각과 함께 선다", async ({ page }) =>
    {
        await send(page, "README 의 오타를 고쳐 줘");
        await approveAll(page, 1);

        await page.getByRole("button", { name: /^사건 \d+$/ }).click();

        const log = page.getByRole("region", { name: "사건" });

        await expect(log.getByText(/^사건 \d+개 · 훅 \d+번 · 글 조각 \d+개$/)).toBeVisible();
        await expect(log.locator('li[data-kind="hook"]').filter({ hasText: "PreToolUse" }).first()).toBeVisible();
        await expect(log.locator('li[data-kind="permission.answered"]').filter({ hasText: "승인" })).toHaveCount(1);
        await expect(page.getByPlaceholder("이어서 말하기")).toBeInViewport();
    });
});
