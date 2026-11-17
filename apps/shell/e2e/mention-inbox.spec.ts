import { expect, test, type Browser, type Page } from "@playwright/test";

import { COLLEAGUE, ME, SEED_PASSWORD } from "./auth";
import { composer } from "./helpers";

/**
 * 채널에서 호출한 사람의 「내 활동」(2026-11-09). 「나」가 팀 채널에서 동료(이서연)를 호출하면, 동료의 브라우저에서 「내 활동」 배지가 서고 알림이 보이며,
 * 「스레드 보기」가 그 메시지의 스레드 칸을 열고 그 알림을 읽음으로 적는다.
 *
 * ⚠ 누구에게 알림이 가는지 · 읽음이 사람마다인지는 커널의 `channel-mention-notice.test.ts` 와 DB 의 계약이 확인한다. 여기서는 두 사람의
 *    브라우저를 잇는 흐름과 배지 · 링크만 본다.
 */
const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};

test("채널에서 동료를 호출하면 동료의 「내 활동」에 배지와 알림이 서고, 「스레드 보기」가 그 스레드를 열며 읽음으로 적는다", async ({ page, browser }) =>
{
    const stamp = crypto.randomUUID().slice(0, 8);
    const name = `멘션 알림 ${stamp}`;
    const team = await (await page.request.post("/api/teams", { data: { name } })).json() as { id: string };
    const members = await (await page.request.get("/api/org/members")).json() as { members: ReadonlyArray<{ userId: string; name?: string }> };
    const colleagueId = members.members.find((member) => member.name === COLLEAGUE.name)?.userId ?? "";

    expect((await page.request.post(`/api/teams/${team.id}/members`, { data: { member: { type: "user", userId: colleagueId } } })).ok()).toBe(true);

    // 「나」가 @ 팝오버로 동료를 선택해 멘션한다
    await page.goto(`/teams/${team.id}`);
    await composer(page).fill(`@${COLLEAGUE.name.slice(0, 2)}`);
    // ⚠ 후보는 채널 피드와 함께 온다. 후보가 서기 전에 Enter 를 누르면 선택하지 않고 「@이서」만 보낸다
    await expect(page.getByRole("listbox", { name: "멘션할 이름" }).getByRole("option", { name: COLLEAGUE.name })).toHaveAttribute("aria-selected", "true");
    await composer(page).press("Enter");
    await composer(page).pressSequentially(`초안 봐 주세요 ${stamp}`);
    await composer(page).press("Enter");
    await expect(page.getByRole("article", { name: `${ME.name} 님의 메시지` }).filter({ hasText: stamp })).toBeVisible();

    // 동료의 「내 활동」에 배지가 서고, 알림이 보인다
    const colleague = await signedIn(browser, COLLEAGUE.email);

    await colleague.goto("/sessions");
    await expect(colleague.getByRole("link", { name: /^내 활동, .*읽지 않은 알림 \d+개/ })).toBeVisible();
    await colleague.goto("/inbox");

    const notice = colleague.getByRole("list", { name: "받은 알림" }).getByRole("listitem").filter({ hasText: stamp });

    await expect(notice).toContainText(`${ME.name} 님이 #${name}에서 호출했어요`);
    await expect(notice).toHaveAttribute("data-unread", "true");

    // 「스레드 보기」가 그 메시지의 스레드 칸을 열고, 돌아오면 읽은 알림이다
    await notice.getByRole("link", { name: "스레드 보기" }).click();
    await expect(colleague).toHaveURL(new RegExp(`/teams/${team.id}\\?thread=`));
    await expect(colleague.getByRole("region", { name: "스레드" })).toContainText(stamp);
    await colleague.goto("/inbox");
    await expect(colleague.getByRole("list", { name: "받은 알림" }).getByRole("listitem").filter({ hasText: stamp })).toHaveAttribute("data-unread", "false");
    await colleague.context().close();
});
