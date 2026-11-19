import { expect, test } from "@playwright/test";

import { approveUntilIdle, readmeText, README, REMOVE, REMOVE_FOLLOW_UP, say, send, TAPED_README, transcript } from "./helpers";

/**
 * 세션 하나의 큰 길. 승인 · 마크다운 · 이어 말하기 · 새로 고침. 세션은 테스트마다 새 배포된 에이전트와의 DM 이다(`send`).
 * ⚠ 창의 재생은 테이프만 쓴다(2026-11-11). 첫 메시지에 맞는 테이프가 없는 말은 「이 말의 테이프가 없어요」로 멈춘다. 옛 이벤트 녹화는 커널 시험에서만 재생한다.
 */
test.describe("세션", () =>
{
    test("테이프가 없는 말을 보내면 그 턴이 멈추고 npm run record 로 테이프를 뜨라고 알린다", async ({ page }) =>
    {
        await send(page, "테이프가 없을 아무 말");

        await expect(transcript(page).getByText("테이프가 없을 아무 말")).toBeVisible();
        await expect(page.getByRole("alert").filter({ hasText: "이 말의 테이프가 없어요" })).toBeVisible();
    });

    test("고치는 도구는 승인 카드가 서고, 실행 중 표시는 걸린 시간과 함께 기다린다고 적고, 허용하면 작업 폴더의 README 가 고쳐지고, 답은 마크다운으로 그린다", async ({ page }) =>
    {
        await send(page, README);

        const card = page.locator('[data-slot="approval"]');

        await expect(card.first().getByText(/될까요\?$/)).toBeVisible();
        await expect(page.getByRole("status")).toHaveText(/^(\d+분 )?\d+초 · (\S+ 토큰 · )?승인을 기다리는 중$/);

        await approveUntilIdle(page);

        await expect(card).toHaveCount(0);
        await expect(transcript(page).locator('[data-slot="markdown"]').last()).toBeVisible();
        expect(await readmeText(page)).not.toContain("lsit");
    });

    test("끝난 세션에 이어 말하면 같은 세션이 다시 실행되고, 지난 턴에 더한 명령이 README 에 적혀 있다", async ({ page }) =>
    {
        await send(page, REMOVE);
        await approveUntilIdle(page);

        await say(page, REMOVE_FOLLOW_UP);
        await approveUntilIdle(page);

        expect(await readmeText(page)).toContain("remove");
    });

    test("「README 고쳐 줘」를 테이프로 재생하면 승인 카드가 서고, 허용하면 작업 폴더의 README 가 실제로 바뀐다. 재생도 도구를 진짜로 실행한다", async ({ page }) =>
    {
        // ⚠ 시나리오 `recordings/readme-typo` 를 Haiku 5.5 · 승인 요청으로 떴다. 테이프로 실행되는 턴은 입력칸에서 무엇을 선택했든 시나리오의 모델 · 권한 방식으로 실행된다
        await send(page, TAPED_README);
        await expect(page.locator('[data-slot="approval"]').first()).toBeVisible();
        await approveUntilIdle(page);

        const readme = await readmeText(page);

        expect(readme).toContain("npm install\n");
        expect(readme).not.toContain("lsit");
    });

    test("새로 고쳐도 지난 대화가 돌아온다", async ({ page }) =>
    {
        await send(page, README);
        await approveUntilIdle(page);

        const answer = await transcript(page).locator('[data-slot="markdown"]').last().innerText();

        await page.reload();

        await expect(transcript(page).getByText(README)).toBeVisible();
        await expect(transcript(page).locator('[data-slot="markdown"]').last()).toHaveText(answer);
    });
});
