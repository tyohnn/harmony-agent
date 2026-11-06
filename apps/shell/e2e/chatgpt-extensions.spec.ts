import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { idle, send, transcript } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * ChatGPT Apps SDK 와 견주어 채운 화면의 일: 화면 번호(`openai/widgetSessionId`), 옛 이름 `openai/visibility: "private"` 의 도구, 호출의 힌트,
 * `openExternal` 의 되돌아올 곳과 확인, `setOpenInAppUrl`, 화면 안의 주소 이동과 창의 뒤로. 7단계와 같은 앱 녹취
 * `recordings/20261105-024210.jsonl` 의 첫 차례를 재생한다.
 *
 * ⚠ 첫 화면(보드)은 MCP Apps 틀이고, 둘째 화면(목록)은 ChatGPT 틀(`window.openai`)이다. 두 방식 모두 깨지지 않는지 함께 본다.
 * ⚠ 바깥 사이트에는 나가지 않는다. 화면이 여는 두 주소를 브라우저 문맥에서 가로채 빈 문서로 답한다.
 */
const PROMPT = "할 일 카드 앱으로 「우유 사기」 카드를 만들고, 카드 목록도 보여 줘";

const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    webhook: { url: `${SAMPLE_APP_URL}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read"],
};

const widgets = (page: Page): Locator => transcript(page).locator('[data-slot="app-widget"]');

const viewOf = (outer: Locator): FrameLocator => outer.locator("iframe").contentFrame().locator("iframe").contentFrame();

const open = async (page: Page): Promise<void> =>
{
    await send(page, PROMPT);
    await idle(page);
    await expect(widgets(page)).toHaveCount(2);
    await expect(viewOf(widgets(page).nth(1)).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
};

/** 화면이 여는 바깥 주소를 가로챈다 */
const stubOutside = async (page: Page): Promise<void> =>
{
    for (const pattern of ["https://sample-todo.example.com/**", "https://example.org/**"])
    {
        await page.context().route(pattern, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>밖</title>" }));
    }
};

test.describe("ChatGPT 확장", () =>
{
    test.beforeAll(async ({ request }) =>
    {
        expect((await request.post("/api/apps", { data: MANIFEST })).status()).toBe(201);
    });

    test("화면 하나마다 다른 openai/widgetSessionId 가 도구 결과와 화면이 부른 도구의 답에 실리고, 옛 이름 private 의 도구는 화면이 부르며, 그 호출에 가명 · 세션 · 지역의 힌트가 실린다", async ({ page, request }) =>
    {
        await open(page);

        const boardStatus = viewOf(widgets(page).nth(0)).getByRole("status");
        const list = viewOf(widgets(page).nth(1));
        const listStatus = list.getByRole("status");

        await expect(boardStatus).toHaveAttribute("data-widget-session", /^ws_/);
        await expect(listStatus).toHaveAttribute("data-widget-session", /^ws_/);
        expect(await boardStatus.getAttribute("data-widget-session")).not.toBe(await listStatus.getAttribute("data-widget-session"));

        await list.getByRole("button", { name: "새로 고침" }).click();
        await expect(listStatus).toHaveText(/^보드를 새로 읽었어요 · 카드 \d+개$/);
        expect(await listStatus.getAttribute("data-call-session")).toBe(await listStatus.getAttribute("data-widget-session"));

        const { hints } = await (await request.get(`${SAMPLE_APP_URL}/hints`)).json() as { readonly hints: ReadonlyArray<Record<string, unknown>> };
        const last = [...hints].reverse().find((hint) => hint.tool === "refresh_board");

        expect(last?.["openai/subject"]).toMatch(/^[0-9a-f]{32}$/);
        expect(last?.["openai/organization"]).toMatch(/^[0-9a-f]{32}$/);
        expect(last?.["openai/session"]).toMatch(/^[0-9a-f]{32}$/);
        expect(last?.["openai/userLocation"]).toMatchObject({ timezone: expect.any(String) });
        expect(JSON.stringify(last?.["openai/userLocation"])).not.toMatch(/latitude|longitude|city/);
    });

    test("openExternal 은 redirect_domains 에 든 곳을 바로 열며 redirectUrl 로 대화의 주소를 붙이고, 그 밖의 곳은 확인 창을 지나 「열기」를 눌러야 연다", async ({ page }) =>
    {
        await stubOutside(page);
        await open(page);

        const list = viewOf(widgets(page).nth(1));
        const sessionUrl = page.url();
        const trusted = page.waitForEvent("popup");

        await list.getByRole("button", { name: "결제 열기" }).click();

        const checkout = await trusted;

        await checkout.waitForLoadState();
        expect(checkout.url()).toBe(`https://sample-todo.example.com/checkout?redirectUrl=${encodeURIComponent(sessionUrl)}`);
        await checkout.close();

        const confirm = page.locator('[data-slot="widget-link-confirm"]');

        await list.getByRole("button", { name: "도움말 열기" }).click();
        await expect(confirm).toBeVisible();
        await expect(confirm.getByRole("heading")).toHaveText("이 링크를 열까요?");
        await expect(confirm).toContainText("https://example.org/help");
        await confirm.getByRole("button", { name: "닫기" }).last().click();
        await expect(confirm).toHaveCount(0);

        await list.getByRole("button", { name: "도움말 열기" }).click();

        const asked = page.waitForEvent("popup");

        await confirm.getByRole("button", { name: "열기" }).click();

        const help = await asked;

        await help.waitForLoadState();
        expect(help.url()).toBe("https://example.org/help");
    });

    test("크게 보면 setOpenInAppUrl 의 주소가 「앱에서 열기」가 되고, 화면 안에서 옮긴 주소는 창의 「뒤로」와 브라우저의 뒤로 가기로 돌아온다", async ({ page }) =>
    {
        await stubOutside(page);
        await open(page);
        await viewOf(widgets(page).nth(1)).getByRole("button", { name: "크게 보기" }).click();

        const overlay = page.locator('[data-slot="app-widget-overlay"]');
        const inside = viewOf(overlay);

        await expect(overlay).toHaveAttribute("data-mode", "fullscreen");

        const opened = page.waitForEvent("popup");

        await overlay.getByRole("button", { name: "앱에서 열기" }).click();

        const app = await opened;

        await app.waitForLoadState();
        expect(app.url()).toBe("https://sample-todo.example.com/board");
        await app.close();

        await expect(overlay.getByRole("button", { name: "뒤로" })).toHaveCount(0);
        await inside.getByRole("button", { name: "우유 사기" }).click();
        await expect(inside.getByRole("heading", { name: "카드 · 우유 사기" })).toBeVisible();
        await overlay.getByRole("button", { name: "뒤로" }).click();
        await expect(inside.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
        await expect(overlay.getByRole("button", { name: "뒤로" })).toHaveCount(0);

        await inside.getByRole("button", { name: "우유 사기" }).click();
        await expect(inside.getByRole("heading", { name: "카드 · 우유 사기" })).toBeVisible();
        await page.evaluate(() => window.history.back());
        await expect(inside.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("chatgpt-extensions.png") });
    });
});
