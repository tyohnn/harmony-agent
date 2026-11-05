import { expect, test, type APIRequestContext, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { idle, send, transcript } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 7b-2 의 완료 조건. OAuth 로 지켜지는 본보기 앱(`/secure/mcp`)을 본보기 앱의 시험용 인가 서버로 연결하고, 앱 녹취를 재생한다.
 *
 * ⚠ 앱 번호는 `sample-todo` 다. 녹취(`recordings/20261105-024210.jsonl`)의 화면이 그 번호를 가리키기 때문이다. 그 번호를 열린 자리(`/mcp`)로
 *    설치해 쓰는 앱 e2e · 앱 권한 e2e 와 함께 돌면 서로 덮으므로, 이 파일은 Playwright 의 따로 선 프로젝트(`oauth`)로 다른 e2e 가 모두
 *    끝난 뒤에 돈다(`playwright.config.ts`). 끝에 열린 자리로 되돌려 둔다.
 * ⚠ 재생은 모델 길로 앱 서버를 부르지 않는다. 녹취의 도구 호출이 서고, 화면 길(화면 틀 · 화면의 도구)이 금고의 토큰으로 지켜지는 자리를 지난다.
 *    모델 길의 머리는 커널 테스트가 잰다.
 */
const PROMPT = "할 일 카드 앱으로 「우유 사기」 카드를 만들고, 카드 목록도 보여 줘";

const OPEN = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    webhook: { url: `${SAMPLE_APP_URL}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read"],
};

const SECURE = { ...OPEN, server: { url: `${SAMPLE_APP_URL}/secure/mcp` } };

const widgets = (page: Page): Locator => transcript(page).locator('[data-slot="app-widget"]');

/** 화면의 문서. 다른 출처의 샌드박스 프록시(바깥 iframe) 안의 안쪽 iframe 이다(7b-1) */
const viewOf = (widget: Locator): FrameLocator => widget.locator("iframe").contentFrame().locator("iframe").contentFrame();

const stats = async (request: APIRequestContext): Promise<{ readonly authorized: Readonly<Record<string, number>>; readonly revoked: number }> =>
    (await request.get(`${SAMPLE_APP_URL}/oauth/test/stats`)).json();

/** 앱 화면이 띄우지 못한 자리의 단추로 연결한다. 시험용 인가 서버의 동의 화면에서 허용하면 콜백을 지나 세션으로 돌아온다 */
const connectFromWidget = async (page: Page, label: "연결하기" | "다시 연결하기"): Promise<void> =>
{
    await widgets(page).nth(0).getByRole("button", { name: label, exact: true }).click();
    await expect(page.getByRole("heading", { name: "할 일 카드에 연결할까요?" })).toBeVisible();
    await page.getByRole("button", { name: "허용" }).click();
    await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}\?app-connect=sample-todo%3Aconnected$/);
};

test.describe("앱 연결", () =>
{
    test("OAuth 로 지켜지는 본보기 앱을 시험용 인가 서버로 연결하면 녹취의 화면이 서고 화면의 도구가 토큰으로 불리며, 철회되면 다시 연결하고, 연결을 끊으면 다시 막힌다", async ({ page, request }) =>
    {
        expect((await request.post("/api/apps", { data: SECURE })).status()).toBe(201);
        await request.delete("/api/apps/sample-todo/oauth");

        try
        {
            // 연결하지 않았으면 녹취가 낸 화면이 서지 못하고, 그 자리에 연결하기가 선다
            await send(page, PROMPT);
            await idle(page);
            await expect(widgets(page)).toHaveCount(2);
            await expect(widgets(page).nth(0)).toContainText("앱에 연결해 주세요.");
            await expect(widgets(page).nth(0).locator('[data-slot="app-connection"]')).toContainText("연결 안 됨");
            await page.screenshot({ path: test.info().outputPath("apps-oauth-connect.png") });

            // 사람이 인가 서버에서 허용하면 콜백을 지나 세션으로 돌아오고, 화면이 금고의 토큰으로 화면 틀을 읽는다
            await connectFromWidget(page, "연결하기");

            const boardView = viewOf(widgets(page).nth(0));

            await expect(boardView.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
            await expect(viewOf(widgets(page).nth(1)).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();

            // 화면의 단추가 부른 도구(쓰는 도구라 cards.write 가 있어야 한다)가 토큰을 싣고 지켜지는 자리를 지난다
            const before = (await stats(request)).authorized.complete_card ?? 0;

            await boardView.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }).click();
            await expect(boardView.getByRole("status")).toHaveText("「우유 사기」 카드를 끝냈어요.");
            expect((await stats(request)).authorized.complete_card ?? 0).toBe(before + 1);
            await page.screenshot({ path: test.info().outputPath("apps-oauth.png") });

            // 인가 서버가 토큰을 모두 철회하면 갱신이 거절되어 다시 연결해야 하고, 다시 연결하면 돌아온다
            await request.post(`${SAMPLE_APP_URL}/oauth/test/revoke`);
            await page.reload();
            await expect(widgets(page).nth(0).locator('[data-slot="app-connection"]')).toContainText("다시 연결 필요");
            await connectFromWidget(page, "다시 연결하기");
            await expect(viewOf(widgets(page).nth(0)).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();

            // 앱 목록에서 연결을 끊으면 인가 서버에 철회를 알리고, 세션의 화면은 다시 막힌다
            const sessionPath = new URL(page.url()).pathname;
            const revokedBefore = (await stats(request)).revoked;
            const card = page.getByRole("list", { name: "설치한 앱" }).locator('[data-app="sample-todo"]');

            await page.goto("/apps");
            await expect(card.locator('[data-slot="app-connection"]')).toContainText("연결됨");
            await card.getByRole("button", { name: "할 일 카드 연결 끊기" }).click();
            await expect(card.locator('[data-slot="app-connection"]')).toContainText("연결 안 됨");
            expect((await stats(request)).revoked).toBe(revokedBefore + 1);

            await page.goto(sessionPath);
            await expect(widgets(page).nth(0)).toContainText("앱에 연결해 주세요.");
        }
        finally
        {
            await request.delete("/api/apps/sample-todo/oauth");
            await request.post("/api/apps", { data: OPEN });
        }
    });
});
