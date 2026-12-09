import { expect, test } from "@playwright/test";

/**
 * 채널의 목적(2026-11-06). 걷은 캔버스의 자리를 맡는 짧은 글이다. 프로젝트를 만들 때 적고 프로젝트 화면 오른쪽 「컨텍스트」 탭에서 고친다(2026-11-18, 「설정」에서 옮긴 것은 2026-12-09).
 * 팀의 목적(팀 정보 창)은 팀과 함께 걷었다(2026-11-20).
 */
test.describe("채널의 목적", () =>
{
    test("프로젝트를 만들 때 적은 목적이 오른쪽 「컨텍스트」 탭에 서고 고쳐 저장하면 남으며, 탭은 주소에 남는다", async ({ page }) =>
    {
        const stamp = Date.now();
        const project = `목적 프로젝트 ${stamp}`;

        // 프로젝트 화면에서 연 프로젝트의 목적을 오른쪽 「컨텍스트」 탭에서 고친다
        await page.goto("/projects");
        await page.getByRole("button", { name: "새 프로젝트" }).click();

        const creating = page.getByRole("dialog", { name: "새 프로젝트" });

        await creating.getByRole("textbox", { name: "새 프로젝트 이름" }).fill(project);
        await creating.getByRole("textbox", { name: "목적 (선택)" }).fill("행사 일정을 모아요");
        await creating.getByRole("button", { name: "만들기", exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
        // ⚠ 화면이 깨어나기 전에 누르면 놓친다. 눌림이 설 때까지 다시 누른다
        const contextTab = page.getByRole("tablist", { name: "사이드 패널" }).getByRole("tab", { name: "컨텍스트" });

        await expect(async () =>
        {
            await contextTab.click();
            await expect(contextTab).toHaveAttribute("aria-selected", "true", { timeout: 1000 });
        }).toPass();
        await expect(page).toHaveURL(/\?tab=context$/);

        const dialog = page.getByRole("region", { name: "컨텍스트" });

        await expect(dialog.getByRole("textbox", { name: "목적" })).toHaveValue("행사 일정을 모아요");
        await dialog.getByRole("textbox", { name: "목적" }).fill("");

        const savedProject = page.waitForResponse((response) => response.request().method() === "POST" && response.request().headers()["next-action"] !== undefined);

        await dialog.getByRole("button", { name: "목적 저장" }).click();
        await savedProject;
        await expect(dialog.getByRole("button", { name: "목적 저장" })).toBeDisabled();
        // 다른 탭으로 옮기면 주소에서 걷히고, 새로고침해도 「컨텍스트」 탭은 주소로 열려 서버가 저장한 목적을 읽는다
        await page.getByRole("tablist", { name: "사이드 패널" }).getByRole("tab", { name: /^세션/ }).click();
        await expect(page).not.toHaveURL(/tab=context/);
        await page.goto(`${new URL(page.url()).pathname}?tab=context`);
        await expect(page.getByRole("region", { name: "컨텍스트" }).getByRole("textbox", { name: "목적" })).toHaveValue("");
    });
});
