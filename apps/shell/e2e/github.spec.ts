import { expect, test } from "@playwright/test";

/**
 * 환경의 저장소(2026-11-08). 조직이 깃허브 앱을 설치하지 않았으면 환경 양식은 사용자 지정 › 깃허브로 가는 안내를 보이고, 설치하면 설치가 닿는
 * 저장소에서 골라 저장한다. 깃허브는 가짜다(`packages/kernel/src/testing/fake-github-server.ts`). 설치 화면은 묻지 않고 콜백으로 돌려보낸다.
 *
 * ⚠ 장부는 e2e 실행마다 쌓인다. 지난 실행이 남긴 설치를 먼저 풀고 시작한다. 설치를 쓰는 e2e 는 이것 하나다.
 */
test.describe("깃허브와 환경의 저장소", () =>
{
    test("깃허브 앱을 설치한 조직은 환경 양식에서 저장소를 골라 저장하고, 설치하지 않은 조직은 조직 설정으로 가는 안내를 본다", async ({ page }) =>
    {
        const environment = `저장소 환경 ${crypto.randomUUID()}`;

        await page.goto("/customize/github");

        const uninstall = page.getByRole("button", { name: "연결 끊기" });

        await expect(page.getByRole("button", { name: /^(설치하기|저장소 고르기)$/ })).toBeVisible();

        if (await uninstall.isVisible())
        {
            await uninstall.click();
            await page.getByRole("alertdialog").getByRole("button", { name: "연결 끊기" }).click();
        }

        await expect(page.getByText("깃허브 앱을 설치하면 환경에서 저장소를 고를 수 있어요.")).toBeVisible();

        await page.goto("/agents/environments/new");

        const section = page.getByRole("region", { name: "저장소", exact: true });

        await expect(section.getByText("깃허브 앱을 설치하면 저장소를 고를 수 있어요.")).toBeVisible();
        await section.getByRole("link", { name: "깃허브 설정" }).click();
        await expect(page).toHaveURL(/\/customize\/github$/);

        await page.getByRole("button", { name: "설치하기", exact: true }).click();
        await expect(page).toHaveURL(/\/customize\/github\?result=installed$/);

        const repositories = page.getByRole("list", { name: "저장소" });

        await expect(repositories.getByRole("listitem")).toHaveText(["e2e-org/api비공개", "e2e-org/web"]);

        await page.goto("/agents/environments/new");
        await page.getByRole("textbox", { name: "환경 이름" }).fill(environment);
        await page.getByRole("combobox", { name: "저장소" }).selectOption("e2e-org/api");
        await expect(page.getByRole("textbox", { name: "브랜치" })).toHaveAttribute("placeholder", "trunk");
        await page.getByRole("button", { name: "환경 만들기" }).click();
        await expect(page).toHaveURL(/\/agents\/environments\/[0-9a-f-]{36}$/);

        // 만들기 양식이 화면 전환으로 잠깐 함께 남으므로, 새로 읽은 상세에서 잰다
        await page.reload();
        await expect(page.getByRole("combobox", { name: "저장소" })).toHaveValue("e2e-org/api");
        await expect(page.getByRole("textbox", { name: "브랜치" })).toHaveValue("");
    });
});
