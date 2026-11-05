import { expect, test } from "@playwright/test";

import { approveAll, idle, README, REMOVE, REMOVE_FOLLOW_UP, say, send, transcript } from "./helpers";

/**
 * 세션 하나의 큰 길. 승인 · 마크다운 · 이어 말하기 · 새로 고침.
 */
test.describe("세션", () =>
{
    test("녹취가 없는 말을 보내면 그 차례가 멈추고 실물로 한 번 돌리라고 알린다", async ({ page }) =>
    {
        await send(page, "녹취가 없을 아무 말");

        await expect(transcript(page).getByText("녹취가 없을 아무 말")).toBeVisible();
        await expect(page.getByRole("alert").filter({ hasText: "이 말의 녹취가 없어요" })).toBeVisible();
    });

    test("고치는 명령은 승인 카드가 명령을 자르지 않고 다 보이며, 도는 중 표시는 걸린 시간과 함께 기다린다고 적고, 허용하면 돌고, 답은 마크다운으로 그린다", async ({ page }) =>
    {
        await send(page, README);

        const card = page.locator('[data-slot="approval"]');

        await expect(card.getByText("이 명령을 실행해도 될까요?")).toBeVisible();
        await expect(card.locator("pre")).toContainText("README.md && git diff");
        await expect(page.getByRole("status")).toHaveText(/^(\d+분 )?\d+초 · (\S+ 토큰 · )?승인을 기다리는 중$/);
        await expect(transcript(page).getByText("List files and show README")).toBeVisible();

        await approveAll(page, 1);

        await expect(card).toHaveCount(0);
        await expect(transcript(page).locator('[data-slot="markdown"] code').filter({ hasText: "README.md" }).first()).toBeVisible();
        await expect(transcript(page).locator('[data-slot="markdown"] li')).toHaveCount(3);
    });

    test("끝난 세션에 이어 말하면 같은 세션이 다시 돌고, 지난 차례를 기억한 답이 온다", async ({ page }) =>
    {
        await send(page, REMOVE);
        await approveAll(page, 3);

        await say(page, REMOVE_FOLLOW_UP);

        await expect(transcript(page).getByText("README에는 이미 앞 단계에서 넣어 두었어요", { exact: false })).toBeVisible();
        await idle(page);
    });

    test("녹취와 다른 말로 이어 말하면 그 차례만 멈추고, 입력칸은 다시 쉰다", async ({ page }) =>
    {
        await send(page, README);
        await approveAll(page, 1);

        await say(page, "녹취에 없는 다음 말");

        await expect(page.getByRole("alert").filter({ hasText: "녹취가 여기서 끝나요" })).toBeVisible();
        await idle(page);
    });

    test("새로 고쳐도 지난 대화가 돌아오고, 사이드바의 「최근 세션」에 선다", async ({ page }) =>
    {
        await send(page, README);
        await approveAll(page, 1);

        const path = new URL(page.url()).pathname;

        await page.reload();

        await expect(transcript(page).getByText("의 오타를 고쳤습니다", { exact: false })).toBeVisible();
        await expect(page.locator(`a[href="${path}"]`).first()).toBeVisible();
    });
});
