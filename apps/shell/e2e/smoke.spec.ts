import { expect, test } from "@playwright/test";

import { composer, IDLE } from "./helpers";

/**
 * 스모크. 창이 뜨고 실물 앱과 같은 사이드바와 입력칸이 서는지를 잰다.
 */
test.describe("창", () =>
{
    test("뿌리 주소로 오면 새 세션 화면으로 가고, 사이드바의 자리와 입력칸이 선다", async ({ page }) =>
    {
        await page.goto("/");

        await expect(page).toHaveURL(/\/sessions$/);

        for (const label of ["새로 만들기", "검색", "프로젝트", "아티팩트", "예약됨", "사용자 지정"])
        {
            await expect(page.getByRole("button", { name: label }).or(page.getByRole("link", { name: label }))).toBeVisible();
        }

        await expect(composer(page)).toHaveAttribute("placeholder", IDLE);
        await expect(page.getByRole("button", { name: "모델과 노력" })).toHaveText(/Opus 5\.5\s*중간/);
        await expect(page.getByRole("button", { name: "권한 방식" })).toHaveText("자동");
    });

    test("모델 메뉴는 모델 넷과 노력 · 더 많은 모델을 보이고, 고른 것이 단추에 선다", async ({ page }) =>
    {
        await page.goto("/sessions");
        await page.getByRole("button", { name: "모델과 노력" }).click();

        for (const label of ["Opus 5.5", "Fable 5.1", "Sonnet 5.5", "Haiku 5.5", "노력", "더 많은 모델"])
        {
            await expect(page.getByRole("menuitem", { name: label })).toBeVisible();
        }

        await page.getByRole("menuitem", { name: "Haiku 5.5" }).click();
        await page.getByRole("button", { name: "모델과 노력" }).click();
        await page.getByRole("menuitem", { name: "노력" }).hover();
        await expect(page.getByText("더 높은 노력은 더 철저한 응답을 의미하지만")).toBeVisible();
        await page.getByRole("menuitem", { name: /^낮음/ }).click();

        await expect(page.getByRole("button", { name: "모델과 노력" })).toHaveText(/Haiku 5\.5\s*낮음/);
    });

    test("「+」 메뉴는 파일 또는 사진 추가 · 슬래시 명령어 · 커넥터를 보이고, 「/」 를 적으면 슬래시 명령을 찾는다", async ({ page }) =>
    {
        await page.goto("/sessions");
        await page.getByRole("button", { name: "첨부와 도구" }).click();

        await expect(page.getByRole("menuitem", { name: /파일 또는 사진 추가/ })).toBeVisible();
        await expect(page.getByRole("menuitem", { name: /슬래시 명령어/ })).toBeVisible();
        await expect(page.getByRole("menuitem", { name: /커넥터/ })).toBeVisible();

        await page.keyboard.press("Escape");
        await composer(page).fill("/rev");
        await expect(page.getByRole("listbox", { name: "슬래시 명령" }).getByRole("option").first()).toContainText("review");
    });
});
