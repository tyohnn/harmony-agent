import { expect, test } from "@playwright/test";

/**
 * 환경의 저장소(2026-11-08). 조직이 깃허브 앱을 설치하지 않았으면 환경 양식은 사용자 지정 › 깃허브로 가는 안내를 보이고, 설치하면 설치가 닿는
 * 저장소에서 선택해 저장한다. 깃허브는 가짜다(`packages/kernel/src/testing/fake-github-server.ts`). 설치 화면은 묻지 않고 콜백으로 돌려보낸다.
 *
 * ⚠ DB 는 e2e 실행마다 쌓인다. 지난 실행이 남긴 설치를 먼저 풀고 시작한다. 설치를 쓰는 e2e 는 이것 하나다.
 */
test.describe("깃허브와 환경의 저장소", () =>
{
    test("깃허브 앱을 설치한 조직은 환경 양식에서 저장소를 선택해 저장하고, 설치하지 않은 조직은 조직 설정으로 가는 안내를 본다", async ({ page }) =>
    {
        const environment = `저장소 환경 ${crypto.randomUUID()}`;
        const openNewEnvironment = async (): Promise<void> =>
        {
            await page.goto("/agents/new");
            await page.getByRole("button", { name: "빈 에이전트로 시작" }).click();
            await expect(page).toHaveURL(/\/agents\/[0-9a-f-]{36}$/);
            await page.goto(`${new URL(page.url()).pathname}/deploy`);
            await page.getByRole("combobox", { name: "환경" }).click();
            await page.getByRole("button", { name: "새 환경 추가" }).click();
        };

        await page.goto("/customize/github");

        const uninstall = page.getByRole("button", { name: "연결 끊기" });

        await expect(page.getByRole("button", { name: /^(설치하기|저장소 선택)$/ })).toBeVisible();

        if (await uninstall.isVisible())
        {
            await uninstall.click();
            await page.getByRole("alertdialog").getByRole("button", { name: "연결 끊기" }).click();
        }

        await expect(page.getByText("깃허브 앱을 설치하면 환경에서 저장소를 선택할 수 있어요.")).toBeVisible();

        await openNewEnvironment();

        const section = page.getByRole("region", { name: "저장소", exact: true });

        await expect(section.getByText("깃허브 앱을 설치하면 저장소를 선택할 수 있어요.")).toBeVisible();
        await section.getByRole("link", { name: "깃허브 설정" }).click();
        await expect(page).toHaveURL(/\/customize\/github$/);

        await page.getByRole("button", { name: "설치하기", exact: true }).click();
        await expect(page).toHaveURL(/\/customize\/github\?result=installed$/);

        const repositories = page.getByRole("list", { name: "저장소" });

        await expect(repositories.getByRole("listitem")).toHaveText(["e2e-org/api비공개", "e2e-org/web"]);

        await openNewEnvironment();
        await page.getByRole("textbox", { name: "환경 이름" }).fill(environment);
        await page.getByRole("combobox", { name: "저장소" }).selectOption("e2e-org/api");
        await expect(page.getByRole("textbox", { name: "브랜치" })).toHaveAttribute("placeholder", "trunk");
        await page.getByRole("button", { name: "환경 만들기" }).click();
        await expect(page.getByRole("combobox", { name: "환경" })).toHaveValue(environment);

        // 편집으로 다시 열면 저장한 저장소가 선다
        await page.getByRole("combobox", { name: "환경" }).click();
        await page.getByRole("option", { name: new RegExp(environment) }).hover();
        await page.getByRole("button", { name: `${environment} 편집` }).click();
        await expect(page.getByRole("dialog", { name: "환경 편집" }).getByRole("combobox", { name: "저장소" })).toHaveValue("e2e-org/api");
        await expect(page.getByRole("dialog", { name: "환경 편집" }).getByRole("textbox", { name: "브랜치" })).toHaveValue("");
    });
});
