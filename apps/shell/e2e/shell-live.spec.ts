import { expect, test, type Page } from "@playwright/test";

import { openProject } from "./helpers";

/**
 * 셸 둘레의 신호(2026-11-12). 시계로 창구를 다시 호출하지 않아도, DB 에 닿는 쓰기가 있으면 열어 둔 화면의 사이드바 목록이 새로고침 없이 맞춰진다.
 * 받은편지함의 장면(팀 채널에서 동료를 멘션한 알림)은 팀과 함께 걷었다(2026-11-20). 프로젝트에는 사람을 더하지 않아 사람을 멘션할 채널이 없다.
 *
 * ⚠ 신호의 지문 규칙은 `shellSnapshot.test.ts` 가, 알림이 나는 쓰기는 커널의 `changes.test.ts` 가 잰다. 여기서는 열어 둔 화면이 실제로 맞춰지는지만 본다.
 */

/** 문서를 다시 받으면 사라지는 표지. 새로고침 없이 맞춰졌는지 가른다 */
const markDocument = (page: Page): Promise<void> => page.evaluate(() => { (window as unknown as { shellLiveMark: boolean }).shellLiveMark = true; });

const documentKept = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as { shellLiveMark?: boolean }).shellLiveMark === true);

test("열어 둔 화면에서 다른 길로 프로젝트가 생기면 새로고침 없이 사이드바에 카드로 선다", async ({ page }) =>
{
    const name = `신호 프로젝트 ${crypto.randomUUID().slice(0, 8)}`;

    await page.goto("/projects");
    await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
    await markDocument(page);

    await openProject(page.request, { name });

    await expect(page.getByRole("list", { name: "프로젝트", exact: true }).getByRole("link", { name: new RegExp(name) })).toBeVisible();
    expect(await documentKept(page)).toBe(true);
});
