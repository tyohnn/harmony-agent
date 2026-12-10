import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { appWidgets, composer, idle, pressInWidget, sendWithApp } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * ChatGPT Apps SDK 와 견주어 채운 화면의 일: 화면 번호(`openai/widgetSessionId`), 옛 이름 `openai/visibility: "private"` 의 도구, 호출의 힌트,
 * `openExternal` 의 되돌아올 곳과 확인, `setOpenInAppUrl`, 화면 안의 주소 이동과 창의 뒤로, 콘텐츠 칸 전체를 덮는 크게 보기. 7단계와 같은 앱의 테이프
 * `recordings/app-cards` 의 첫 턴으로 실행된다.
 *
 * ⚠ 첫 화면(보드)은 MCP Apps 프레임이고, 둘째 화면(목록)은 ChatGPT 프레임(`window.openai`)이다. 두 방식 모두 깨지지 않는지 함께 본다.
 * ⚠ 바깥 사이트에는 나가지 않는다. 화면이 여는 두 주소를 브라우저 문맥에서 가로채 빈 문서로 답한다.
 */
const PROMPT = "할 일 카드 앱으로 「우유 사기」 카드를 만들고, 카드 목록을 화면으로 보여 줘";

const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    webhook: { url: `${SAMPLE_APP_URL}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read"],
};

const widgets = (page: Page): Locator => appWidgets(page);

const viewOf = (outer: Locator): FrameLocator => outer.locator("iframe").contentFrame().locator("iframe").contentFrame();

const open = async (page: Page): Promise<void> =>
{
    await sendWithApp(page, PROMPT, "sample-todo");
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

    test("화면 하나마다 다른 openai/widgetSessionId 가 도구 결과와 화면이 호출한 도구의 답에 실리고, 옛 이름 private 의 도구는 화면이 호출하며, 그 호출에 가명 · 세션 · 지역의 힌트가 실린다", async ({ page, request }) =>
    {
        await open(page);

        const boardStatus = viewOf(widgets(page).nth(0)).getByRole("status");
        const list = viewOf(widgets(page).nth(1));
        const listStatus = list.getByRole("status");

        await expect(boardStatus).toHaveAttribute("data-widget-session", /^ws_/);
        await expect(listStatus).toHaveAttribute("data-widget-session", /^ws_/);
        expect(await boardStatus.getAttribute("data-widget-session")).not.toBe(await listStatus.getAttribute("data-widget-session"));

        await pressInWidget(list.getByRole("button", { name: "새로 고침" }));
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

        await pressInWidget(list.getByRole("button", { name: "결제 열기" }));

        const checkout = await trusted;

        await checkout.waitForLoadState();
        expect(checkout.url()).toBe(`https://sample-todo.example.com/checkout?redirectUrl=${encodeURIComponent(sessionUrl)}`);
        await checkout.close();

        const confirm = page.locator('[data-slot="widget-link-confirm"]');

        await pressInWidget(list.getByRole("button", { name: "도움말 열기" }));
        await expect(confirm).toBeVisible();
        await expect(confirm.getByRole("heading")).toHaveText("이 링크를 열까요?");
        await expect(confirm).toContainText("https://example.org/help");
        await confirm.getByRole("button", { name: "닫기" }).last().click();
        await expect(confirm).toHaveCount(0);

        await pressInWidget(list.getByRole("button", { name: "도움말 열기" }));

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
        await pressInWidget(viewOf(widgets(page).nth(1)).getByRole("button", { name: "크게 보기" }));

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
        // 창이 화면 안의 이동을 기록에 업로드한 뒤(「뒤로」가 선 뒤)에 브라우저의 뒤로 가기를 누른다
        await expect(overlay.getByRole("button", { name: "뒤로" })).toBeVisible();
        await page.evaluate(() => window.history.back());
        await expect(inside.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("chatgpt-extensions.png") });
    });

    test("크게 보기는 사이드 패널을 연 채여도 대화 칸부터 사이드 패널까지 콘텐츠 칸 전체를 덮고, 입력칸은 그 위에 떠 있으며, 화면이 받은 높이를 maxHeight 로 알리고, 닫으면 대화 안으로 돌아온다", async ({ page }) =>
    {
        await page.setViewportSize({ width: 1440, height: 900 });
        await open(page);
        await page.getByRole("button", { name: "파일", exact: true }).click();

        const files = page.getByRole("region", { name: "파일" });
        const stage = page.locator('[data-slot="widget-stage"]');
        const pane = page.locator('[data-slot="widget-stage-pane"]');

        await expect(files).toBeVisible();

        const paneBox = await pane.boundingBox();
        const filesBox = await files.boundingBox();
        const stageBox = await stage.boundingBox();

        await pressInWidget(viewOf(widgets(page).nth(1)).getByRole("button", { name: "크게 보기" }));

        const overlay = page.locator('[data-slot="app-widget-overlay"]');
        const inside = viewOf(overlay);

        await expect(overlay).toHaveAttribute("data-mode", "fullscreen");

        // 덮는 자리는 무대(콘텐츠 칸) 전체다. 대화 칸의 왼쪽 끝에서 시작해 연 사이드 패널의 오른쪽 끝까지 간다
        const box = await overlay.boundingBox();

        expect(box).toEqual(stageBox);
        expect(box?.x).toBeCloseTo(paneBox?.x ?? -1, 0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeGreaterThanOrEqual((filesBox?.x ?? 0) + (filesBox?.width ?? 0));
        expect(box?.y).toBeLessThanOrEqual(filesBox?.y ?? -1);

        // 입력칸은 크게 본 화면 위에 떠서 늘 보이고, 콘텐츠 칸의 가운데 아래에 선다. 화면은 입력칸 위쪽만 쓴다
        const dock = page.locator('[data-slot="widget-stage-dock"]');
        const area = overlay.locator('[data-slot="app-widget-frame-area"]');

        await expect(dock).toHaveAttribute("data-floating", "true");
        await expect(composer(page)).toBeVisible();

        const dockBox = await dock.boundingBox();
        const areaBox = await area.boundingBox();

        expect((dockBox?.x ?? 0) + (dockBox?.width ?? 0) / 2).toBeCloseTo((box?.x ?? 0) + (box?.width ?? 0) / 2, 0);
        expect((dockBox?.y ?? 0) + (dockBox?.height ?? 0)).toBeCloseTo((box?.y ?? 0) + (box?.height ?? 0), 0);
        expect((areaBox?.y ?? 0) + (areaBox?.height ?? 0)).toBeLessThanOrEqual((dockBox?.y ?? 0) + 1);
        await expect(composer(page)).toBeEditable();

        // 화면은 층에서 받은 높이를 window.openai.maxHeight 로 받는다
        await expect(inside.getByRole("status")).toHaveAttribute("data-max-height", String(Math.round(areaBox?.height ?? 0)));
        await page.screenshot({ path: test.info().outputPath("fullscreen-after.png") });

        // 닫으면 층이 비고, 화면은 대화 안으로 돌아와 입력칸과 사이드 패널도 제자리에 선다
        await overlay.getByRole("button", { name: "닫기" }).click();
        await expect(overlay).toHaveCount(0);
        await expect(widgets(page).nth(1)).toHaveAttribute("data-mode", "inline");
        await expect(dock).toHaveAttribute("data-floating", "false");
        await expect(files).toBeVisible();
        await expect(viewOf(widgets(page).nth(1)).getByRole("status")).toHaveAttribute("data-max-height", "560");
    });
});
