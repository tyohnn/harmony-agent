import { expect, test } from "@playwright/test";

import { approveUntilIdle, BUSY, composer, idle, README, readmeText, REMOVE, REMOVE_FOLLOW_UP, say, send, transcript } from "./helpers";

/**
 * 실행되는 동안의 입력칸. 대기열 · 지금 보내기 · 멈춤, 그리고 답글(발췌)과 `@` 목록의 위치.
 * ⚠ 테이프 `recordings/readme-fix` · `remove-command` 로 실행된다. 모델의 답만 테이프에서 오고 도구는 진짜로 돌아서, 답의 문구가 아니라 작업 폴더의 파일로 확인한다.
 */
test.describe("입력칸", () =>
{
    test("실행되는 동안에는 안내가 바뀌고 멈춤 버튼이 서며, 멈추면 승인 카드가 거두어지고 「멈췄어요」가 선다", async ({ page }) =>
    {
        await send(page, README);
        await expect(page.locator('[data-slot="approval"]')).toBeVisible();
        await expect(composer(page)).toHaveAttribute("placeholder", BUSY);

        await page.getByRole("button", { name: "멈추기" }).click();

        await expect(transcript(page).getByText("멈췄어요")).toBeVisible();
        await expect(page.locator('[data-slot="approval"]')).toHaveCount(0);
        await idle(page);
    });

    test("실행되는 동안 보낸 메시지는 대기열에 섰다가, 그 턴이 끝나면 다음 턴으로 나간다", async ({ page }) =>
    {
        await send(page, REMOVE);
        await expect(page.locator('[data-slot="approval"]')).toBeVisible();

        await say(page, REMOVE_FOLLOW_UP);

        const queued = page.locator('[data-slot="queued"]');

        await expect(queued).toContainText(REMOVE_FOLLOW_UP);
        await expect(queued).toContainText("대기 중");

        await approveUntilIdle(page);

        await expect(queued).toHaveCount(0);
        // ⚠ 본보기 README 에는 remove 가 없다. 대기열의 말이 다음 턴으로 나가 끝까지 실행됐는지를 파일로 확인한다
        expect(await readmeText(page)).toContain("remove");
    });

    test("대기열의 말을 「지금 보내기」 하면 실행되는 턴을 멈추고 그 말을 바로 보낸다", async ({ page }) =>
    {
        await send(page, REMOVE);
        await expect(page.locator('[data-slot="approval"]')).toBeVisible();
        await say(page, REMOVE_FOLLOW_UP);

        await page.getByRole("button", { name: "지금 보내기" }).click();

        await expect(transcript(page).getByText("멈췄어요")).toBeVisible();
        // ⚠ 테이프는 앞 턴을 끝까지 실행된 대화라, 멈춘 뒤 보낸 메시지의 턴은 고칠 위치가 어긋나 파일로 확인하지 않는다. 그 말이 서고 턴이 끝나는지만 확인한다
        await expect(transcript(page).getByText(REMOVE_FOLLOW_UP)).toBeVisible();
        await approveUntilIdle(page);
    });

    test("대기열에서 뺀 말은 나가지 않는다", async ({ page }) =>
    {
        await send(page, README);
        await expect(page.locator('[data-slot="approval"]')).toBeVisible();
        await say(page, "보내지 않을 말");

        await page.getByRole("button", { name: "대기열에서 제거" }).click();
        await expect(page.locator('[data-slot="queued"]')).toHaveCount(0);

        await approveUntilIdle(page);
        await expect(transcript(page).getByText("보내지 않을 말")).toHaveCount(0);
    });

    test("답의 텍스트를 선택해 「답글」을 누르면 입력칸에 발췌로 붙고, 제거할 수 있다", async ({ page }) =>
    {
        await send(page, README);
        await approveUntilIdle(page);

        const paragraph = transcript(page).locator('[data-slot="markdown"] :is(p, li)').last();

        await paragraph.selectText();
        await paragraph.dispatchEvent("mouseup");
        await page.getByRole("button", { name: "답글" }).click();

        const excerpt = page.locator('[data-slot="composer"] [data-slot="excerpt"]');

        await expect(excerpt).toContainText("발췌");
        await expect(excerpt).toContainText((await paragraph.innerText()).slice(0, 10));

        await page.getByRole("button", { name: "발췌 제거" }).click();
        await expect(excerpt).toHaveCount(0);
    });

    test("첫 메시지를 보낼 화면에서 @ 를 치면 목록이 입력칸 상자 밖, 적는 @ 의 줄 위에 서고 입력칸은 커지지 않는다", async ({ page }) =>
    {
        await page.goto("/sessions");

        const frame = page.locator('[data-slot="composer"]');
        const before = await frame.boundingBox();

        await composer(page).fill("@");

        const list = page.getByRole("listbox", { name: "멘션" });

        await expect(list).toBeVisible();

        const [after, popover, field] = await Promise.all([frame.boundingBox(), list.boundingBox(), composer(page).boundingBox()]);

        expect(after?.height).toBe(before?.height);
        expect((popover?.y ?? 0) + (popover?.height ?? 0)).toBeLessThanOrEqual(field?.y ?? 0);
    });
});
