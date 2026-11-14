import { expect, test } from "@playwright/test";

/**
 * 채널의 계획(2026-11-06). 팀 채널의 「계획」 탭에서 팀원이 작업을 더하고, 동그라미를 눌러 상태를 바꾸고, 삭제한다. 코디네이터가 `plan.update` 로 고친
 * 계획도 같은 탭에 선다(커널의 `system-tools/plan.test.ts`).
 */
test.describe("채널의 계획", () =>
{
    test("팀원이 계획에 작업을 더하고 하는 중 → 끝남으로 바꾼 뒤 삭제한다", async ({ page }) =>
    {
        const team = `계획 팀 ${Date.now()}`;

        await page.goto("/sessions");
        await page.getByRole("button", { name: "팀 만들기" }).click();
        await page.getByRole("textbox", { name: "팀 이름" }).fill(team);
        await page.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/teams\/[0-9a-f-]{36}$/);
        await page.getByRole("tab", { name: "계획" }).click();
        await expect(page.getByText("아직 계획이 없어요")).toBeVisible();

        await page.getByRole("textbox", { name: "새 작업" }).fill("자료 모으기");
        await page.getByRole("button", { name: "추가", exact: true }).click();
        await page.getByRole("button", { name: "자료 모으기, 할 일. 상태 바꾸기" }).click();
        await page.getByRole("button", { name: "자료 모으기, 하는 중. 상태 바꾸기" }).click();
        await expect(page.getByRole("listitem").filter({ hasText: "자료 모으기" })).toHaveAttribute("data-status", "completed");
        await page.reload();
        await page.getByRole("tab", { name: "계획" }).click();
        await expect(page.getByRole("listitem").filter({ hasText: "자료 모으기" })).toHaveAttribute("data-status", "completed");
        await page.getByRole("button", { name: "자료 모으기 삭제" }).click();
        await expect(page.getByText("아직 계획이 없어요")).toBeVisible();
    });
});
