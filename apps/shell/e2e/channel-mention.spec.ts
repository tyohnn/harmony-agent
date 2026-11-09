import { expect, test } from "@playwright/test";

import { composer, deploy, ledTeam } from "./helpers";

/**
 * 채널 입력칸의 `@` 팝오버(2026-11-09). 후보를 묶음마다 세우고, 키보드로 고르며, 채널에 없는 에이전트는 더할지 물은 뒤 이름을 채운다.
 *
 * ⚠ 어떤 후보가 어느 차례로 서는지는 도메인의 `mention-candidates.test.ts` 와 창의 `channel.test.ts` 가 잰다. 여기서는 팝오버 · 키보드 ·
 *    대화 상자 · 커서처럼 브라우저에서만 보이는 것을 잰다.
 */
test.describe("채널 입력칸의 멘션", () =>
{
    test("@ 를 치면 구성원과 채널에 없는 에이전트가 묶음마다 서고, ↑↓ · Enter 로 고르며 Esc 로 닫고, 채널에 없는 에이전트는 추가를 물은 뒤 멘션으로 채운다", async ({ page, request }) =>
    {
        const stamp = crypto.randomUUID().slice(0, 8);
        const { teamId, lead } = await ledTeam(request, `멘션 ${stamp}`);
        const outsider = `바깥봇 ${stamp}`;

        await deploy(request, outsider);
        await page.goto(`/teams/${teamId}`);

        const field = composer(page);
        const list = page.getByRole("listbox", { name: "부를 이름" });

        // @ 만 쳐도 팝오버가 서고, 구성원 에이전트와 채널에 없는 에이전트가 서로 다른 묶음에 선다
        await field.fill("@");
        await expect(list).toBeVisible();
        await expect(list.getByRole("option", { name: lead })).toBeVisible();
        await expect(list.getByRole("option", { name: new RegExp(`${outsider}.*채널에 없음`) })).toBeVisible();

        // 목록은 적는 @ 의 자리 위에 선다. 앞에 글이 길면 목록도 그만큼 오른쪽에 선다
        const leftOf = async (): Promise<number> => (await list.boundingBox())?.x ?? 0;
        const start = await leftOf();

        await field.fill("앞에 적은 글이 조금 길어요 @");
        await expect.poll(leftOf).toBeGreaterThan(start + 100);

        // Esc 로 닫는다
        await field.press("Escape");
        await expect(list).toBeHidden();

        // 다시 적으면 서고, 첫 줄이 골라져 있어 Enter 로 그 이름을 채운다
        await field.fill(`안녕 @${lead.slice(0, -2)}`);
        await expect(list.getByRole("option", { name: lead })).toHaveAttribute("aria-selected", "true");
        await field.press("Enter");
        await expect(field).toHaveValue(`안녕 @${lead} `);
        await expect(list).toBeHidden();

        // 채널에 없는 에이전트를 ↓ 로 골라 Enter 를 누르면 추가를 묻고, 추가하면 멘션으로 채운다
        await field.fill("@");
        await expect(list.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
        await field.fill(`@${outsider}`);
        await field.press("ArrowDown");
        await field.press("ArrowUp");
        await field.press("Enter");

        const dialog = page.getByRole("alertdialog");

        await expect(dialog).toContainText(`#멘션 ${stamp}에 추가할까요?`);
        await dialog.getByRole("button", { name: "추가하기" }).click();
        await expect(field).toHaveValue(`@${outsider} `);

        // 추가한 에이전트는 이제 구성원으로 선다
        await field.fill("@");
        await expect(list.getByRole("option", { name: outsider, exact: true })).toBeVisible();
    });
});
