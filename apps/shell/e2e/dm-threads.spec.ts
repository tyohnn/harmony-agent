import { expect, test } from "@playwright/test";

import { approveUntilIdle, composer, deploy, README, transcript } from "./helpers";

/**
 * DM 의 스레드(2026-11-08). 브라우저에서만 보이는 흐름 하나를 테스트한다: DM 의 답에서 「스레드에서 답하기」로 스레드를 열고, 스레드 화면의 「완료하기」를
 * 누르면 DM 에 알림이 서고 그 답 아래 「답글 n개」와 「스레드」 사이드 패널의 해결됨이 선다.
 *
 * ⚠ 그룹 · 답글 수 · 카드의 규칙은 셸의 `lib/dmThreads.test.ts`, 스레드의 범위 · 끝남 · 알림은 커널의 `dm-threads.test.ts` 가 확인한다.
 * ⚠ 테스트마다 새 배포를 세운다. DM 은 (배포, 사람)마다 하나라 다른 실행의 DM 과 섞이지 않게 한다.
 */
test.describe("DM 의 스레드", () =>
{
    test("DM 의 답에서 스레드를 열고 완료하면 DM 에 알림이 서고, 그 답 아래 답글과 사이드 패널의 해결됨이 선다", async ({ page }) =>
    {
        const deployment = await deploy(page.request, `비서 ${Date.now()}`);

        await page.goto(`/sessions?instance=${deployment}`);
        await expect(page.locator('[data-slot="first-message"]')).toHaveAttribute("data-recipient", deployment);
        await composer(page).fill(README);
        await composer(page).press("Enter");
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await approveUntilIdle(page);

        const dm = page.url();

        await page.getByRole("button", { name: "스레드에서 답하기" }).last().click();
        await page.getByRole("textbox", { name: "스레드에 보낼 메시지" }).fill("표지만 따로 볼게");
        await page.getByRole("button", { name: "보내기" }).click();
        await expect(page).not.toHaveURL(dm);

        await page.getByRole("button", { name: "완료하기" }).click();
        await expect(transcript(page).getByText("김지수 님이 스레드를 완료했어요")).toBeVisible();

        await page.getByRole("button", { name: "DM으로 돌아가기" }).click();
        await expect(page).toHaveURL(dm);
        await expect(transcript(page).getByText("스레드를 완료했어요: 표지만 따로 볼게", { exact: false })).toBeVisible();
        await expect(transcript(page).getByRole("button", { name: /^답글 \d+개$/ })).toBeVisible();

        await page.getByRole("button", { name: "스레드 1" }).click();
        await expect(page.getByRole("region", { name: "스레드" }).getByRole("button", { name: "해결됨 · 1" })).toBeVisible();
    });
});
