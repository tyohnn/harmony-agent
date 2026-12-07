import { expect, test, type Page } from "@playwright/test";

import { approveUntilIdle, README, send } from "./helpers";

/**
 * 머리와 오른쪽 칸. 연 사이드 패널이 없으면 세션 레일이 서고, 사이드 패널은 그 자리에서 한 열에 둘씩 위아래로 나뉘어 서고 넘치면 다음 열로 간다. 제목 메뉴로 이름을 바꾸고 보관하고 삭제한다.
 */
const moreMenu = (page: Page) => page.locator('[data-slot="session-header"]').getByRole("button", { name: "더 보기" });

test.describe("머리와 사이드 패널", () =>
{
    test("세션 정보 레일은 고객 모드에서 서지 않고, 계정 메뉴의 「디버그 모드」를 켜면 기본으로 서며, 파일 사이드 패널을 열면 그 자리를 갖다가 닫으면 레일이 돌아오고, 머리의 단추로 레일을 끄고 켠다", async ({ page }) =>
    {
        await send(page, README);
        await approveUntilIdle(page);

        const toggle = page.getByRole("button", { name: "세션 정보" });
        const info = page.getByRole("region", { name: "세션 정보" });
        const files = page.getByRole("region", { name: "파일" });

        // 기본은 고객 모드라 레일도 그 단추도 없다(2026-11-17). 계정 메뉴에서 디버그 모드를 켜면 그 자리에서 선다
        await expect(info).toHaveCount(0);
        await expect(toggle).toHaveCount(0);
        await page.getByRole("button", { name: "계정과 조직" }).click();
        await page.getByRole("menuitemcheckbox", { name: "디버그 모드" }).click();
        await page.keyboard.press("Escape");

        // 테이프(`recordings/readme-fix`)로 실행되는 턴은 클로드 코드가 진짜로 실행되어 턴 끝에 문맥을 잰다
        await expect(toggle).toHaveAttribute("aria-pressed", "true");
        await expect(info.getByText("환경", { exact: true })).toBeVisible();
        await expect(info.getByText(/비서 \S+의 홈/)).toBeVisible();
        await expect(info.getByText("컨텍스트", { exact: true })).toBeVisible();
        await expect(info.getByText(/^\d+% 사용됨/)).toBeVisible();
        await expect(info.getByText(/^마지막 턴 · \d+턴 · [\d.]+초 · \$[\d.]+$/)).toBeVisible();
        await expect(info.getByRole("button", { name: /커넥터/ })).toContainText(/\d+개 연결됨/);
        await expect(info.getByText("결과물", { exact: true })).toBeVisible();

        await page.getByRole("button", { name: "파일", exact: true }).click();
        await expect(info).toHaveCount(0);
        await expect(toggle).toHaveAttribute("aria-pressed", "false");
        await expect(files.getByText("열린 파일이 없어요")).toBeVisible();

        await files.getByRole("button", { name: "README.md" }).click();
        await expect(files).toContainText("# 할일 메모");
        await files.getByPlaceholder("파일 필터링...").fill("index");
        await expect(files.getByRole("button", { name: "index.js" })).toBeVisible();
        await expect(files.getByRole("button", { name: "package.json" })).toHaveCount(0);

        await files.getByRole("button", { name: "닫기" }).click();
        await expect(files).toHaveCount(0);
        await expect(info.getByText("환경", { exact: true })).toBeVisible();
        await expect(toggle).toHaveAttribute("aria-pressed", "true");

        await toggle.click();
        await expect(info).toHaveCount(0);
        await page.getByRole("button", { name: "파일", exact: true }).click();
        await expect(files).toBeVisible();
        await toggle.click();
        await expect(files).toHaveCount(0);
        await expect(info.getByText("환경", { exact: true })).toBeVisible();
    });

    test("「더 보기」로 계획과 백그라운드 작업을 켜고 끄며, 계획은 「작업」 아래 목록을, 백그라운드 작업은 실행 중과 완료 묶음을 보이고, 사이드 패널이 넷이면 2×2 로 선다", async ({ page }) =>
    {
        await send(page, README);
        await approveUntilIdle(page);

        await moreMenu(page).click();
        await expect(page.getByRole("menuitemcheckbox")).toHaveText([/백그라운드 작업/, /계획/]);
        await page.getByRole("menuitemcheckbox", { name: /계획/ }).click();
        await page.keyboard.press("Escape");

        const plan = page.getByRole("region", { name: "계획" });

        await expect(page.getByRole("region", { name: "세션 정보" })).toHaveCount(0);
        await expect(plan.getByText("작업", { exact: true })).toBeVisible();
        await expect(plan.getByText("에이전트가 작업 목록을 만들면 여기에 표시돼요.")).toBeVisible();

        await moreMenu(page).click();
        await expect(page.getByRole("menuitemcheckbox", { name: /계획/ })).toHaveAttribute("aria-checked", "true");
        await page.getByRole("menuitemcheckbox", { name: /백그라운드 작업/ }).click();
        await page.keyboard.press("Escape");

        const background = page.getByRole("region", { name: "백그라운드 작업" });

        await expect(background.getByRole("button", { name: /^실행 중 \d+$/ })).toHaveAttribute("aria-expanded", "true");
        await expect(background.getByRole("button", { name: /^완료 \d+$/ })).toHaveAttribute("aria-expanded", "true");
        await expect(background.getByRole("button", { name: "완료한 작업 삭제" })).toBeVisible();
        await expect(plan).toBeVisible();

        await background.getByRole("button", { name: "크게 보기" }).click();
        await expect(plan).toHaveCount(0);
        await background.getByRole("button", { name: "원래 크기로" }).click();
        await expect(plan).toBeVisible();

        // 사이드 패널은 한 열에 둘까지 서고 셋째부터 다음 열로 넘어가 넷이면 2×2 다
        const columns = page.locator('[data-slot="right-panels-column"]');

        await expect(columns).toHaveCount(1);
        await page.getByRole("button", { name: "변경 사항", exact: true }).click();
        await page.getByRole("button", { name: "파일", exact: true }).click();
        await expect(columns).toHaveCount(2);
        await expect(columns.nth(0).getByRole("heading")).toHaveText(["변경 사항", "파일"]);
        await expect(columns.nth(1).getByRole("heading")).toHaveText(["백그라운드 작업", "계획"]);
    });

    test("제목 메뉴의 트랜스크립트 보기 › 이벤트와 훅을 열면 오간 이벤트와 훅이 시각과 함께 선다", async ({ page }) =>
    {
        await send(page, README);
        await approveUntilIdle(page);

        await page.getByRole("button", { name: "세션 메뉴" }).click();
        await page.getByRole("menuitem", { name: "트랜스크립트 보기" }).hover();
        await page.getByRole("menuitem", { name: "이벤트와 훅" }).click();

        const log = page.getByRole("region", { name: "이벤트", exact: true });

        await expect(log.getByText(/^이벤트 \d+개 · 훅 \d+번 · 글 조각 \d+개$/)).toBeVisible();
        await expect(log.locator('li[data-kind="hook"]').filter({ hasText: "PreToolUse" }).first()).toBeVisible();
    });

    test("제목 메뉴로 이름을 바꾸면 머리에 새 이름이 서고 새로 고쳐도 남으며, R 을 눌러도 이름 바꾸기가 열린다", async ({ page }) =>
    {
        await send(page, README);
        await approveUntilIdle(page);

        await page.getByRole("button", { name: "세션 메뉴" }).click();

        for (const label of ["이름 변경", "링크 복사", "트랜스크립트 보기", "보관", "삭제"])
        {
            await expect(page.getByRole("menuitem", { name: new RegExp(label) })).toBeVisible();
        }

        await page.keyboard.press("r");
        await page.getByRole("textbox", { name: "세션 이름" }).fill("README 손보기 e2e");
        await page.getByRole("button", { name: "바꾸기" }).click();

        await expect(page.getByRole("button", { name: "세션 메뉴" })).toContainText("README 손보기 e2e");
        await page.reload();
        await expect(page.getByRole("button", { name: "세션 메뉴" })).toContainText("README 손보기 e2e");
    });

    test("보관하면 새 세션 화면으로 가고, 삭제는 한 번 더 묻는다", async ({ page }) =>
    {
        await send(page, README);
        await approveUntilIdle(page);
        await page.getByRole("button", { name: "세션 메뉴" }).click();
        await page.getByRole("menuitem", { name: /보관/ }).click();
        await expect(page).toHaveURL(/\/sessions$/);

        await send(page, README);
        await approveUntilIdle(page);
        await page.getByRole("button", { name: "세션 메뉴" }).click();
        await page.getByRole("menuitem", { name: /삭제/ }).click();
        await expect(page.getByText("세션을 삭제할까요?")).toBeVisible();
        await page.getByRole("button", { name: "삭제", exact: true }).click();
        await expect(page).toHaveURL(/\/sessions$/);
    });
});
