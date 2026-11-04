import { expect, test, type Page } from "@playwright/test";

import { approveAll, composer, README } from "./helpers";

/**
 * 정의와 인스턴스(5단계). 사용자 지정에서 정의를 만들고 고치고 고용하며, 인스턴스로 세션을 연다.
 *
 * ⚠ 기억이 인스턴스마다 따로 쌓이는지는 커널 테스트(`packages/kernel/src/instances.test.ts`)가 잰다. 녹취 재생은 파일을 쓰지 않는다.
 */
const createAgent = async (page: Page, name: string): Promise<void> =>
{
    await page.goto("/customize");
    await page.getByRole("textbox", { name: "새 에이전트 이름" }).fill(name);
    await page.getByRole("button", { name: "만들기" }).click();
    await expect(page.getByRole("button", { name: "새 버전으로 저장" })).toBeVisible();
};

test.describe("정의와 인스턴스", () =>
{
    test("정의를 고치면 버전이 하나씩 쌓이고, 바뀐 것이 없는 저장은 버전을 그대로 둔다", async ({ page }) =>
    {
        await createAgent(page, `리뷰어 ${Date.now()}`);

        await page.getByRole("textbox", { name: /시스템 프롬프트/ }).fill("고치기 전에 늘 테스트부터 돌려요.");
        await page.getByRole("button", { name: "새 버전으로 저장" }).click();
        await expect(page.getByRole("status")).toHaveText("새 버전으로 저장했어요 · v2");

        await page.getByRole("button", { name: "새 버전으로 저장" }).click();
        await expect(page.getByRole("status")).toHaveText("바뀐 것이 없어 버전을 그대로 두었어요.");

        const versions = page.getByRole("region", { name: "버전" });

        await expect(versions.getByRole("listitem")).toHaveCount(2);
        await expect(versions.getByRole("listitem").first()).toContainText("v2");
        await expect(versions.getByRole("listitem").first()).toContainText("고치기 전에 늘 테스트부터 돌려요.");
    });

    test("같은 정의로 둘을 고용하면 홈이 따로 서고, 「새 세션」은 그 인스턴스의 홈에서 정의의 버전을 고정해 연다", async ({ page }) =>
    {
        const stamp = Date.now();

        await createAgent(page, `비서 ${stamp}`);

        for (const name of [`하나 ${stamp}`, `둘 ${stamp}`])
        {
            await page.getByRole("textbox", { name: "인스턴스 이름" }).fill(name);
            await page.getByRole("button", { name: "고용" }).click();
            await expect(page.getByRole("region", { name: "인스턴스" }).getByText(name, { exact: true })).toBeVisible();
        }

        const rows = page.getByRole("region", { name: "인스턴스" }).getByRole("listitem");
        const homes = await rows.locator(".font-mono").allTextContents();

        expect(new Set(homes).size).toBe(2);

        await rows.filter({ hasText: `하나 ${stamp}` }).getByRole("button", { name: "메모리" }).click();
        await expect(rows.filter({ hasText: `하나 ${stamp}` }).getByText("아직 적은 기억이 없어요", { exact: false })).toBeVisible();

        await rows.filter({ hasText: `하나 ${stamp}` }).getByRole("link", { name: "새 세션" }).click();
        await expect(page).toHaveURL(/\/sessions\?instance=/);
        await expect(page.getByText(`「하나 ${stamp}」의 홈 폴더에서 일해요`, { exact: false })).toBeVisible();

        await composer(page).fill(README);
        await composer(page).press("Enter");
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await expect(page.locator('[data-slot="session-header"]')).toContainText(`하나 ${stamp} · v1`);
        await approveAll(page, 1);

        await page.getByRole("button", { name: "세션 정보" }).click();

        const info = page.getByRole("region", { name: "세션 정보" });

        await expect(info.getByText(`하나 ${stamp}의 홈`)).toBeVisible();
        await expect(info.getByRole("button", { name: /메모리/ })).toContainText("0개");
    });
});
