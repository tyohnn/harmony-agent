import { expect, test } from "@playwright/test";

import { approveAll, README, send } from "./helpers";

/**
 * 머리와 오른쪽 칸. 곁칸은 위아래로 나뉘어 서고, 제목 메뉴로 이름을 바꾸고 보관하고 지운다.
 */
test.describe("머리와 곁칸", () =>
{
    test("세션 정보와 파일을 열면 오른쪽 칸이 위아래로 나뉘고, 파일 나무에서 고른 파일이 왼쪽에 열린다", async ({ page }) =>
    {
        await send(page, README);
        await approveAll(page, 1);

        await page.getByRole("button", { name: "세션 정보" }).click();
        await page.getByRole("button", { name: "파일", exact: true }).click();

        const info = page.getByRole("region", { name: "세션 정보" });
        const files = page.getByRole("region", { name: "파일" });

        await expect(info.getByText("환경")).toBeVisible();
        await expect(info.getByText("컨텍스트")).toBeVisible();
        await expect(info.getByText("커넥터")).toBeVisible();
        await info.getByRole("button", { name: /컨텍스트/ }).click();
        await expect(info.getByText("마지막 차례 · 5턴 · 16.8초 · $0.078")).toBeVisible();
        await expect(files.getByText("열린 파일이 여기에 표시됩니다")).toBeVisible();

        await files.getByRole("button", { name: "README.md" }).click();
        await expect(files).toContainText("# 할일 메모");

        await files.getByPlaceholder("파일 필터링...").fill("index");
        await expect(files.getByRole("button", { name: "index.js" })).toBeVisible();
        await expect(files.getByRole("button", { name: "package.json" })).toHaveCount(0);
    });

    test("「더 보기」는 백그라운드 작업과 계획을 체크로 켜고 끄며, 계획 곁칸은 작업 목록을 보인다", async ({ page }) =>
    {
        await send(page, README);
        await approveAll(page, 1);

        await page.getByRole("button", { name: "더 보기" }).click();
        await expect(page.getByRole("menuitemcheckbox")).toHaveText([/백그라운드 작업/, /계획/]);
        await page.getByRole("menuitemcheckbox", { name: /계획/ }).click();
        await page.keyboard.press("Escape");

        const plan = page.getByRole("region", { name: "계획" });

        await expect(plan.getByText("작업", { exact: true })).toBeVisible();
        await expect(plan.getByText("에이전트가 작업 목록을 만들면 여기에 표시돼요.")).toBeVisible();

        await page.getByRole("button", { name: "더 보기" }).click();
        await expect(page.getByRole("menuitemcheckbox", { name: /계획/ })).toHaveAttribute("aria-checked", "true");
        await page.getByRole("menuitemcheckbox", { name: /백그라운드 작업/ }).click();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("region", { name: "백그라운드 작업" }).getByText("돌고 있는 백그라운드 작업이 없어요.")).toBeVisible();
    });

    test("제목 메뉴의 트랜스크립트 보기 › 사건과 훅을 열면 오간 사건과 훅이 시각과 함께 선다", async ({ page }) =>
    {
        await send(page, README);
        await approveAll(page, 1);

        await page.getByRole("button", { name: "세션 메뉴" }).click();
        await page.getByRole("menuitem", { name: "트랜스크립트 보기" }).hover();
        await page.getByRole("menuitem", { name: "사건과 훅" }).click();

        const log = page.getByRole("region", { name: "사건", exact: true });

        await expect(log.getByText(/^사건 \d+개 · 훅 \d+번 · 글 조각 \d+개$/)).toBeVisible();
        await expect(log.locator('li[data-kind="hook"]').filter({ hasText: "PreToolUse" }).first()).toBeVisible();
    });

    test("제목 메뉴로 이름을 바꾸면 머리와 사이드바에 새 이름이 서고, R 을 눌러도 이름 바꾸기가 열린다", async ({ page }) =>
    {
        await send(page, README);
        await approveAll(page, 1);

        await page.getByRole("button", { name: "세션 메뉴" }).click();

        for (const label of ["다음에서 열기", "이름 변경", "링크 복사", "트랜스크립트 보기", "클라우드 환경 편집", "보관", "삭제"])
        {
            await expect(page.getByRole("menuitem", { name: new RegExp(label) })).toBeVisible();
        }

        await page.keyboard.press("r");
        await page.getByRole("textbox", { name: "세션 이름" }).fill("README 손보기 e2e");
        await page.getByRole("button", { name: "바꾸기" }).click();

        await expect(page.getByRole("button", { name: "세션 메뉴" })).toContainText("README 손보기 e2e");
        await page.reload();
        await expect(page.locator(`a[href="${new URL(page.url()).pathname}"]`).first()).toContainText("README 손보기 e2e");
    });

    test("보관하면 새 세션 화면으로 가고 사이드바에서 빠지며, 삭제는 한 번 더 묻는다", async ({ page }) =>
    {
        await send(page, README);
        await approveAll(page, 1);

        const archived = new URL(page.url()).pathname;

        await page.getByRole("button", { name: "세션 메뉴" }).click();
        await page.getByRole("menuitem", { name: /보관/ }).click();
        await expect(page).toHaveURL(/\/sessions$/);
        await expect(page.locator(`a[href="${archived}"]`)).toHaveCount(0);

        await send(page, README);
        await approveAll(page, 1);
        await page.getByRole("button", { name: "세션 메뉴" }).click();
        await page.getByRole("menuitem", { name: /삭제/ }).click();
        await expect(page.getByText("세션을 삭제할까요?")).toBeVisible();
        await page.getByRole("button", { name: "삭제", exact: true }).click();
        await expect(page).toHaveURL(/\/sessions$/);
    });
});
