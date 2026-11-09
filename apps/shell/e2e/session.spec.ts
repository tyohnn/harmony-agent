import { expect, test } from "@playwright/test";

import { approveAll, approveUntilIdle, composer, idle, newDm, README, REMOVE, REMOVE_FOLLOW_UP, say, send, TAPED_README, transcript } from "./helpers";

/**
 * 세션 하나의 큰 길. 승인 · 마크다운 · 이어 말하기 · 새로 고침. 세션은 테스트마다 새 배포와의 DM 이다(`send`).
 * ⚠ DM 의 재생은 차례마다 같은 말의 녹취를 찾는다. 녹취에 없는 말은 첫 말이든 이어 말이든 「이 말의 녹취가 없어요」로 멈춘다.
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

    test("「README 고쳐 줘」를 테이프로 재생하면 승인 카드가 서고, 허용하면 작업 폴더의 README 가 실제로 바뀐다. 재생도 도구를 진짜로 돌린다", async ({ page }) =>
    {
        // ⚠ 시나리오 `recordings/readme-typo` 를 Haiku 5.5 · 승인 요청으로 떴다. 모델이 다르면 테이프와 짝지어지지 않으므로 입력칸에서 같은 것을 고른다
        await newDm(page);
        await page.getByRole("button", { name: "모델과 노력" }).click();
        await page.getByRole("menuitem", { name: "Haiku 5.5" }).click();
        await page.getByRole("button", { name: "권한 방식" }).click();
        await page.getByRole("menuitem", { name: /^승인 요청/ }).click();
        await composer(page).fill(TAPED_README);
        await composer(page).press("Enter");
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await expect(page.locator('[data-slot="approval"]').first()).toBeVisible();
        await approveUntilIdle(page);

        const id = page.url().split("/").at(-1) ?? "";
        const readme = (await (await page.request.get(`/api/sessions/${id}/files/content?path=README.md`)).json()) as { readonly text: string };

        expect(readme.text).toContain("npm install\n");
        expect(readme.text).not.toContain("lsit");
    });

    test("새로 고쳐도 지난 대화가 돌아온다", async ({ page }) =>
    {
        await send(page, README);
        await approveAll(page, 1);
        await page.reload();

        await expect(transcript(page).getByText("의 오타를 고쳤습니다", { exact: false })).toBeVisible();
    });
});
