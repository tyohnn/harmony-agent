import { expect, test, type Browser, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { COLLEAGUE, SEED_PASSWORD } from "./auth";
import { appWidgets, idle, pressInWidget, sendWithApp } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 앱 화면의 공유(3a) · 공개 링크(3b) · 공개 링크를 막는 조직 설정(7단계). `widgets.spec.ts` 와 같은 앱 · 같은 테이프(`recordings/app-cards`)로 실행된다.
 *
 * ⚠ 공개 링크 테스트는 조직 설정을 잠시 막았다가 곧바로 다시 허용한다. 같은 조직에서 공개 링크를 켜는 e2e 는 이 파일에만 둔다.
 * ⚠ 화면은 「나」 혼자인 비공개 프로젝트의 세션에 선다(DM 을 걷은 뒤, 2026-11-17). 동료가 볼 수 없는 세션이라 공유와 공개 링크 모두 한 번 더 확인하고,
 *   동료의 「공유한 화면」 목록에 서지 않는다. 공개 프로젝트(`sendWithApp` 의 기본값)면 확인이 서지 않는다.
 */
const PROMPT = "할 일 카드 앱으로 「우유 사기」 카드를 만들고, 카드 목록을 화면으로 보여 줘";

const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    webhook: { url: `${SAMPLE_APP_URL}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read"],
};

/** 새 브라우저 문맥에 그 계정으로 들어간다. 「나」의 상태를 바꾸지 않는다 */
const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};

const widgets = (page: Page): Locator => appWidgets(page);

const viewOf = (outer: Locator): FrameLocator => outer.locator("iframe").contentFrame().locator("iframe").contentFrame();

/** 「나」 혼자인 비공개 프로젝트에서 첫 메시지를 보내고 두 화면이 선 뒤의 세션 번호 */
const open = async (page: Page): Promise<string> =>
{
    await sendWithApp(page, PROMPT, "sample-todo", { visibility: "private" });
    await idle(page);
    await expect(widgets(page)).toHaveCount(2);
    await expect(viewOf(widgets(page).nth(1)).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();

    return new URL(page.url()).pathname.split("/").at(-1) ?? "";
};

test.describe("앱 화면의 공유", () =>
{
    test.beforeAll(async ({ request }) =>
    {
        expect((await request.post("/api/apps", { data: MANIFEST })).status()).toBe(201);
    });

    test("화면의 「공유」에서 조직에 공유하고 링크를 복사하면, 다른 구성원(이서연)이 그 링크로 보기만 하는 화면을 보고, 공유를 끝내면 404 다 — 다른 출처 iframe 의 읽기 전용 화면은 브라우저에서만 보인다", async ({ page, browser }) =>
    {
        // ⚠ 이 화면은 「나」 혼자인 비공개 프로젝트에 섰다. 조직보다 좁은 자리의 화면이라 공유하려면 한 번 더 확인한다
        await open(page);
        await pressInWidget(viewOf(widgets(page).nth(1)).getByRole("button", { name: "크게 보기" }));

        const overlay = page.locator('[data-slot="app-widget-overlay"]');

        await overlay.getByRole("button", { name: "공유", exact: true }).click();

        const dialog = page.locator('[data-slot="widget-share"]');

        await dialog.getByRole("button", { name: "조직에 공유하기" }).click();
        await expect(dialog.locator('[data-slot="share-widen"]')).toHaveText("이 세션을 볼 수 없는 조직 멤버도 이 화면을 볼 수 있어요.");
        await dialog.getByRole("button", { name: "그래도 공유하기" }).click();

        const link = dialog.getByRole("textbox", { name: "공유 링크" });

        await expect(dialog.getByRole("status")).toHaveText("조직에 공유했어요");

        await expect(link).toHaveValue(/\/shared\/[0-9a-f-]{36}$/);

        const url = new URL(await link.inputValue()).pathname;
        const colleague = await signedIn(browser, COLLEAGUE.email);

        await colleague.goto(url);

        const shared = colleague.locator('[data-slot="shared-screen"]');

        await expect(shared).toContainText("김지수 님이");
        await expect(shared).toContainText("공유한 때의 모습이에요. 보기만 할 수 있어요.");
        await expect(shared.locator("iframe").contentFrame().locator("iframe").contentFrame().getByRole("listitem").filter({ hasText: "우유 사기" }).first()).toBeVisible();
        expect(await shared.locator("iframe").getAttribute("sandbox")).not.toContain("allow-forms");

        // 드라이브 겹의 「공유한 화면」 목록에는 서지 않는다. 동료가 볼 수 없는 비공개 프로젝트의 공유라 링크로만 열린다(5단계)
        await colleague.getByRole("link", { name: "드라이브", exact: true }).click();
        await colleague.getByRole("link", { name: "공유한 화면", exact: true }).click();
        await expect(colleague).toHaveURL(/\/drive\/shares$/);
        await expect(colleague.getByRole("heading", { name: "공유한 화면" })).toBeVisible();
        await expect(colleague.locator('[aria-busy="true"]')).toHaveCount(0);
        await expect(colleague.locator(`[data-share="${url.split("/").at(-1) ?? ""}"]`)).toHaveCount(0);
        await colleague.goto(url);

        // 공유를 끝내면 그 링크는 찾을 수 없다
        await dialog.getByRole("button", { name: "공유 끝내기" }).click();
        await expect(dialog.getByRole("button", { name: "조직에 공유하기" })).toBeVisible();
        expect((await colleague.request.get(`/api/shares/${url.split("/").at(-1) ?? ""}`)).status()).toBe(404);
        await colleague.reload();
        await expect(colleague.getByText("이 링크로는 화면을 찾을 수 없어요.", { exact: false })).toBeVisible();
        await colleague.context().close();
    });

    test("공유한 화면의 공개 링크를 켜면 로그인하지 않은 브라우저가 /p/<키> 로 앱 이름과 날짜만 단 보기만 하는 화면을 보고, 그 쪽은 noindex · no-referrer 이며, 끄거나 조직 소유자가 「공개 링크 허용」을 끄면 404 다 — 로그인 관문을 지나지 않는 쪽과 머리는 브라우저에서만 보인다", async ({ page, browser }) =>
    {
        // ⚠ 대화 안의 화면 위 도구 줄(4단계)에서 연다. 크게 보기의 머리에서 여는 길은 위 테스트가 잰다
        await open(page);

        // 대화 안의 화면 위 도구 줄(4단계): 화면마다 「{앱} 도구」 이름을 달고 크게 보기 머리와 같은 단추가 선다
        const tools = widgets(page).nth(1).getByRole("toolbar", { name: / 도구$/ });

        await expect(tools.getByRole("button", { name: "크게 보기", exact: true })).toBeVisible();
        await expect(tools.getByRole("button", { name: "댓글", exact: true })).toBeVisible();
        await widgets(page).nth(1).screenshot({ path: test.info().outputPath("widget-inline-tools.png") });
        await tools.getByRole("button", { name: "공유", exact: true }).click();

        const dialog = page.locator('[data-slot="widget-share"]');
        const section = dialog.locator('[data-slot="public-link"]');

        // ⚠ 비공개 프로젝트의 화면이라 조직 공유와 공개 링크 모두 한 번 더 확인한다
        await dialog.getByRole("button", { name: "조직에 공유하기" }).click();
        await dialog.getByRole("button", { name: "그래도 공유하기" }).click();
        await section.getByRole("button", { name: "공개 링크 만들기" }).click();
        await expect(section.locator('[data-slot="public-widen"]')).toHaveText("이 세션을 볼 수 없는 사람도 이 화면을 볼 수 있어요.");
        await section.getByRole("button", { name: "그래도 공개하기" }).click();

        const link = section.getByRole("textbox", { name: "공개 링크" });

        await expect(link).toHaveValue(/\/p\/[A-Za-z0-9_-]{43}$/);
        await expect(section).toContainText("이 링크는 지금만 볼 수 있어요.");

        const url = new URL(await link.inputValue()).pathname;
        const stranger = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();
        const response = await stranger.goto(url);

        expect(new URL(stranger.url()).pathname).toBe(url);
        expect(response?.headers()["x-robots-tag"]).toContain("noindex");
        expect(response?.headers()["referrer-policy"]).toBe("no-referrer");

        const shown = stranger.locator('[data-slot="public-screen"]');

        await expect(stranger.getByRole("heading", { name: "할 일 카드" })).toBeVisible();
        await expect(shown).toContainText("공유한 모습이에요. 보기만 할 수 있어요.");
        await expect(shown.locator("iframe").contentFrame().locator("iframe").contentFrame().getByRole("listitem").filter({ hasText: "우유 사기" }).first()).toBeVisible();
        await expect(stranger.locator("body")).not.toContainText("김지수");
        await stranger.screenshot({ path: test.info().outputPath("widget-public-share.png") });

        // 공개 링크를 끄면 그 링크는 찾을 수 없다. 조직 안 공유는 그대로다
        await section.getByRole("button", { name: "공개 링크 끄기" }).click();
        await expect(section.getByRole("button", { name: "공개 링크 만들기" })).toBeVisible();
        await stranger.reload();
        await expect(stranger.getByText("이 링크로는 화면을 찾을 수 없어요.", { exact: false })).toBeVisible();

        // 조직 소유자가 구성원 화면 아래 「조직 설정」에서 공개 링크를 막으면 새로 켠 링크도 그 자리에서 404 이고,
        // 대화 상자에는 막았다는 안내만 서며 만들기 단추가 없다(7단계). 다른 e2e 와 겹치지 않게 곧바로 다시 허용한다
        const shareId = (await dialog.getByRole("textbox", { name: "공유 링크" }).inputValue()).split("/").at(-1) ?? "";

        await section.getByRole("button", { name: "공개 링크 만들기" }).click();
        await section.getByRole("button", { name: "그래도 공개하기" }).click();

        const again = new URL(await link.inputValue()).pathname;
        const settings = await page.context().newPage();

        await settings.goto("/members");

        const allow = settings.getByRole("region", { name: "조직 설정" }).getByRole("switch", { name: "공개 링크 허용" });

        await expect(allow).toBeChecked();
        await allow.click();
        await settings.getByRole("alertdialog").getByRole("button", { name: "끄기" }).click();
        await expect(allow).not.toBeChecked();
        await stranger.goto(again);
        await expect(stranger.getByText("이 링크로는 화면을 찾을 수 없어요.", { exact: false })).toBeVisible();
        await stranger.context().close();
        await page.keyboard.press("Escape");
        await tools.getByRole("button", { name: "공유", exact: true }).click();
        await expect(section).toContainText("이 조직에서는 공개 링크를 쓸 수 없어요. 구성원 화면의 조직 설정에서 허용할 수 있어요.");
        await expect(section.getByRole("button", { name: "공개 링크 만들기" })).toHaveCount(0);
        await allow.click();
        await expect(allow).toBeChecked();
        await settings.close();
        await page.keyboard.press("Escape");

        // 만든 사람의 「공유한 화면」 목록에는 그 줄이 「세션 보기」와 함께 서고, 「공유 끝내기」는 확인 창을 거친다(5단계)

        await page.goto("/drive/shares");

        const row = page.getByRole("list", { name: "공유한 화면 목록" }).locator(`[data-share="${shareId}"]`);

        await expect(row.getByRole("button", { name: "할 일 카드 세션 보기" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("drive-shares.png") });
        await row.getByRole("button", { name: "할 일 카드 공유 끝내기" }).click();
        await page.getByRole("alertdialog").getByRole("button", { name: "공유 끝내기" }).click();
        await expect(row).toHaveCount(0);
    });
});
