import { expect, test, type Browser, type Page } from "@playwright/test";

import { ME, SEED_PASSWORD } from "./auth";

/**
 * 조직 만들기 · 초대 · 구성원 빼기(12c). 완료 조건: 나가 조직을 만들고, 동료를 초대하고, 동료가 링크로 들어와 그 조직이 레일에 서고,
 * 나가 동료를 빼면 동료는 온보딩(`/welcome`)으로 간다.
 *
 * ⚠ 초대받는 동료는 실행마다 새 이메일이다. 링크에서 그 자리에 계정을 만들어 그 조직만의 구성원이 되므로, 빠지면 들 조직이 없어 `/welcome` 이다.
 *    시드의 「동료」는 Playground 의 구성원이라 빠져도 Playground 로 들어간다(관문은 쿠키의 조직이 소속에 없으면 첫 소속으로 들인다).
 * ⚠ 조직 쿠키는 그 브라우저 문맥에만 있다. 나와 동료는 저마다 문맥을 새로 열어, 다른 e2e 의 「나」가 고른 조직을 바꾸지 않는다.
 */
const rail = (page: Page) => page.getByRole("navigation", { name: "조직" });

const fresh = async (browser: Browser): Promise<Page> => (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();

test("나가 조직을 만들고 동료를 초대하면 동료가 링크로 들어와 그 조직이 레일에 서고, 나가 동료를 빼면 동료는 /welcome 으로 간다", async ({ browser }) =>
{
    const stamp = Date.now();
    const org = `새 조직 ${stamp}`;
    const email = `invitee-${stamp}@playground.local`;
    const me = await fresh(browser);

    expect((await me.request.post("/api/auth/login", { data: { email: ME.email, password: SEED_PASSWORD } })).status()).toBe(200);

    // 나: 레일의 「+」로 조직을 만들면 그 조직으로 옮겨 간다
    await me.goto("/sessions");
    await rail(me).getByRole("button", { name: "조직 만들기" }).click();
    await me.getByRole("textbox", { name: "조직 이름" }).fill(org);
    await me.getByRole("button", { name: "만들기", exact: true }).click();

    await expect(rail(me).getByRole("link", { name: new RegExp(`^${org}`) })).toHaveAttribute("aria-current", "true");

    // 나: 구성원 화면에서 초대 링크를 만든다
    await me.getByRole("button", { name: "계정과 조직" }).click();
    await me.getByRole("menuitem", { name: "구성원" }).click();
    await expect(me).toHaveURL(/\/members$/);
    await expect(me.getByRole("list", { name: "구성원" })).toContainText(ME.name);

    await me.getByRole("textbox", { name: "초대할 이메일" }).fill(email);
    await me.getByRole("button", { name: "초대 링크 만들기" }).click();

    const link = await me.getByRole("textbox", { name: "초대 링크" }).inputValue();

    expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
    await expect(me.getByRole("list", { name: "기다리는 초대" })).toContainText(email);

    // 동료: 로그인하지 않은 채 링크를 열고, 그 자리에서 계정을 만들어 참여한다
    const peer = await fresh(browser);

    await peer.goto(link);
    await expect(peer.getByRole("heading", { name: `${org}에 참여하기` })).toBeVisible();
    await expect(peer.getByText(email)).toBeVisible();
    await peer.getByRole("textbox", { name: "이름" }).fill("새 동료");
    await peer.getByLabel("비밀번호").fill("invitee-password");
    await peer.getByRole("button", { name: "계정 만들고 참여하기" }).click();

    await expect(peer).toHaveURL(/\/sessions$/);
    await expect(rail(peer).getByRole("link", { name: new RegExp(`^${org}`) })).toHaveAttribute("aria-current", "true");

    // 같은 링크는 다시 쓰지 못한다
    expect((await peer.request.post(`/api/invitations/${encodeURIComponent(link.split("/").pop() ?? "")}/accept`)).status()).toBe(410);

    // 나: 동료가 구성원 목록에 서고 기다리는 초대에서는 빠진다. 동료를 뺀다
    await me.reload();
    await expect(me.getByRole("list", { name: "구성원" })).toContainText("새 동료");
    await expect(me.getByRole("list", { name: "기다리는 초대" })).toHaveCount(0);
    await me.getByRole("button", { name: "새 동료 빼기" }).click();
    await me.getByRole("alertdialog").getByRole("button", { name: "빼기" }).click();
    await expect(me.getByRole("list", { name: "구성원" })).not.toContainText("새 동료");

    // 동료: 다음 요청부터 그 조직에 들지 못하고 온보딩(/welcome)으로 간다
    await peer.goto("/sessions");
    await expect(peer).toHaveURL(/\/welcome$/);
    await expect(peer.getByRole("heading", { name: "반가워요" })).toBeVisible();
    expect((await peer.request.get("/api/me")).status()).toBe(403);

    // 동료: 온보딩에서 이름을 고치고 첫 조직을 세우면 그 조직이 레일에 서고, 조직의 구성원 줄에 고친 이름이 남는다
    const own = `온보딩 ${Date.now()}`;

    await expect(peer.getByRole("textbox", { name: "이름" })).toHaveValue("새 동료");
    await peer.getByRole("textbox", { name: "이름" }).fill("온보딩 동료");
    await peer.getByRole("button", { name: "다음" }).click();
    await peer.getByRole("textbox", { name: "조직 이름" }).fill(own);
    await peer.getByRole("button", { name: "시작하기" }).click();
    await expect(rail(peer).getByRole("link", { name: new RegExp(`^${own}`) })).toHaveAttribute("aria-current", "true");

    const page = await (await peer.request.get("/api/org/members")).json();

    expect(JSON.stringify(page)).toContain("온보딩 동료");

    // 나: 마지막 소유자인 나는 빼지 못한다
    await me.getByRole("button", { name: `${ME.name} 빼기` }).click();
    await me.getByRole("alertdialog").getByRole("button", { name: "빼기" }).click();
    await expect(me.getByRole("alert").filter({ hasText: "마지막 소유자는 뺄 수 없어요" })).toBeVisible();

    await me.context().close();
    await peer.context().close();
});
