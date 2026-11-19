import { expect, test, type Browser, type Page } from "@playwright/test";

import { COLLEAGUE, SEED_PASSWORD } from "./auth";
import { openProjectWithTeam } from "./helpers";

/**
 * 셸 둘레의 신호(2026-11-12). 시계로 창구를 다시 호출하지 않아도, DB 에 닿는 쓰기가 있으면 열어 둔 화면의 사이드바 목록 · 「내 활동」 배지 · 받은편지함이 새로고침 없이 맞춰진다.
 *
 * ⚠ 신호의 지문 규칙은 `shellSnapshot.test.ts` 가, 알림이 나는 쓰기는 커널의 `changes.test.ts` 가 잰다. 여기서는 열어 둔 화면이 실제로 맞춰지는지만 본다.
 */
const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};

/** 문서를 다시 받으면 사라지는 표지. 새로고침 없이 맞춰졌는지 가른다 */
const markDocument = (page: Page): Promise<void> => page.evaluate(() => { (window as unknown as { shellLiveMark: boolean }).shellLiveMark = true; });

const documentKept = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as { shellLiveMark?: boolean }).shellLiveMark === true);

test("열어 둔 화면에서 다른 길로 프로젝트가 생기면 새로고침 없이 사이드바에 카드로 선다", async ({ page }) =>
{
    const name = `신호 프로젝트 ${crypto.randomUUID().slice(0, 8)}`;

    await page.goto("/projects");
    await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
    await markDocument(page);

    await openProjectWithTeam(page.request, { name });

    await expect(page.getByRole("list", { name: "프로젝트", exact: true }).getByRole("link", { name: new RegExp(name) })).toBeVisible();
    expect(await documentKept(page)).toBe(true);
});

test("열어 둔 받은편지함에 알림이 오면 새로고침 없이 목록과 「내 활동」 배지가 맞춰진다", async ({ page, browser }) =>
{
    const stamp = crypto.randomUUID().slice(0, 8);
    const team = await (await page.request.post("/api/teams", { data: { name: `신호 알림 ${stamp}` } })).json() as { id: string };
    const members = await (await page.request.get("/api/org/members")).json() as { members: ReadonlyArray<{ userId: string; name?: string }> };
    const colleagueId = members.members.find((member) => member.name === COLLEAGUE.name)?.userId ?? "";

    expect((await page.request.post(`/api/teams/${team.id}/members`, { data: { member: { type: "user", userId: colleagueId } } })).ok()).toBe(true);

    // 동료가 받은편지함을 열어 둔다
    const colleague = await signedIn(browser, COLLEAGUE.email);

    await colleague.goto("/inbox");
    await expect(colleague.getByRole("heading", { name: "받은편지함" })).toBeVisible();
    await expect(colleague.getByRole("list", { name: "받은 알림" }).getByRole("listitem").filter({ hasText: stamp })).toHaveCount(0);
    await markDocument(colleague);

    // 「나」가 채널에서 동료를 호출한다
    expect((await page.request.post(`/api/channels/team/${team.id}`, { data: { text: `@${COLLEAGUE.name} 봐 주세요 ${stamp}` } })).ok()).toBe(true);

    const notice = colleague.getByRole("list", { name: "받은 알림" }).getByRole("listitem").filter({ hasText: stamp });

    await expect(notice).toHaveAttribute("data-unread", "true");
    await expect(colleague.getByRole("link", { name: /^내 활동, .*읽지 않은 알림 \d+개/ })).toBeVisible();

    // 「읽음으로 표시」는 곧바로 읽음으로 그리고, 배지의 수도 맞춰진다
    await notice.getByRole("button", { name: "읽음으로 표시" }).click();
    await expect(notice).toHaveAttribute("data-unread", "false");
    expect(await documentKept(colleague)).toBe(true);
});
