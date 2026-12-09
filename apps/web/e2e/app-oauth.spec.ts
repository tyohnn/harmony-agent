import { expect, test, type APIRequestContext, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { appWidgets, idle, pressInWidget, sendWithApp } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 7b-2 의 완료 조건. OAuth 로 지켜지는 본보기 앱(`/secure/mcp`)을 본보기 앱의 시험용 인가 서버로 연결하고, 앱의 테이프(`recordings/app-cards`)로
 * 턴을 실행한다.
 *
 * ⚠ 앱 번호는 `sample-todo` 다. 테이프의 도구(`mcp__sample-todo__…`)와 화면이 그 번호를 가리키기 때문이다. 그 번호를 열린 자리(`/mcp`)로
 *    설치해 쓰는 앱 e2e · 앱 권한 e2e 와 함께 실행되면 서로 덮으므로, 이 파일은 Playwright 의 따로 선 프로젝트(`oauth`)로 다른 e2e 가 모두
 *    끝난 뒤에 실행된다(`playwright.config.ts`). 끝에 열린 자리로 되돌려 둔다.
 * ⚠ 테이프는 모델의 답만 대신하고 도구는 진짜로 실행된다(2026-11-11). 연결하지 않은 지켜지는 앱은 모델에 넘기지 않아(`app-turn.ts`) 화면이 서지 않으므로,
 *    지켜지는 자리는 먼저 앱 상세의 「내 연결」에서 연결한 뒤 보낸다. 섞인 인증의 자리는 전송이 열려 연결 없이도 도구가 모델에 간다. 다만 읽기 범위만 받은
 *    연결이면 쓰는 도구(`add_card`)는 모델에 가지 않아 목록 화면 하나만 선다.
 * ⚠ 테스트들이 같은 앱 번호를 다른 자리로 다시 설치하므로 차례대로 실행된다.
 * ⚠ 화면 안에서는 연결하지 않는다. 이 세션은 「나」가 연 세션이라 화면이 「내 연결」로 가는 길을 세우고, 거기서 맺은 연결은 「나」의 대화에만 쓰인다.
 *    연결은 사람마다만이다(`docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`). 조직 전체 · 채널의 연결과 에이전트 계정은 걷었다.
 */
const PROMPT = "할 일 카드 앱으로 「우유 사기」 카드를 만들고, 카드 목록을 화면으로 보여 줘";

const OPEN = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    webhook: { url: `${SAMPLE_APP_URL}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read"],
};

const SECURE = { ...OPEN, server: { url: `${SAMPLE_APP_URL}/secure/mcp` } };

/** 섞인 인증의 자리(ChatGPT 의 securitySchemes). 토큰 없이도 열리고 도구마다 인증을 적는다 */
const MIXED = { ...OPEN, server: { url: `${SAMPLE_APP_URL}/mixed/mcp` } };

const widgets = (page: Page): Locator => appWidgets(page);

/** 앱 상세의 커넥터 줄에 선 내 연결(2026-11-18, 연결은 사람마다만이다) */
const myConnection = (page: Page): Locator => page.locator('[data-slot="app-connection"]').first();

/** 커넥터 줄의 `···` 에서 내 연결을 끊는다 */
const disconnectMine = async (page: Page): Promise<void> =>
{
    await page.getByRole("button", { name: "할 일 카드 메뉴" }).click();
    await page.getByRole("menuitem", { name: "연결 끊기" }).click();
};

/** 화면의 문서. 다른 출처의 샌드박스 프록시(바깥 iframe) 안의 안쪽 iframe 이다(7b-1) */
const viewOf = (widget: Locator): FrameLocator => widget.locator("iframe").contentFrame().locator("iframe").contentFrame();

const stats = async (request: APIRequestContext): Promise<{ readonly authorized: Readonly<Record<string, number>>; readonly revoked: number }> =>
    (await request.get(`${SAMPLE_APP_URL}/oauth/test/stats`)).json();

/** 앱 화면이 띄우지 못한 자리의 길로 「내 연결」에 가서 연결한다. 시험용 인가 서버의 동의 화면에서 허용하면 콜백을 지나 「내 연결」로 돌아오고, 세션으로 돌아간다 */
const connectFromWidget = async (page: Page, label: "연결하기" | "다시 연결", widget = 0): Promise<void> =>
{
    const sessionPath = new URL(page.url()).pathname;

    await widgets(page).nth(widget).getByRole("button", { name: "커넥터 열기" }).click();
    await expect(page).toHaveURL(/\/apps\/sample-todo$/);
    await page.getByRole("button", { name: `할 일 카드 ${label}`, exact: true }).click();
    await expect(page.getByRole("heading", { name: "할 일 카드에 연결할까요?" })).toBeVisible();
    await page.getByRole("button", { name: "허용" }).click();
    await expect(page).toHaveURL(/\/apps\/sample-todo\?app-connect=sample-todo%3Aconnected$/);
    await page.goto(sessionPath);
};

/** 앱 상세의 「내 연결」에서 이 앱을 연결한다(모든 범위를 허락한다) */
const connectMine = async (page: Page): Promise<void> =>
{
    await page.goto("/apps/sample-todo");
    await page.getByRole("button", { name: "할 일 카드 연결하기", exact: true }).click();
    await expect(page.getByRole("heading", { name: "할 일 카드에 연결할까요?" })).toBeVisible();
    await page.getByRole("button", { name: "허용" }).click();
    await expect(page).toHaveURL(/\/apps\/sample-todo\?app-connect=sample-todo%3Aconnected$/);
};

/**
 * 「우유 사기」 카드를 끝내지 않은 카드로 본보기 앱에 둔다. 카드는 본보기 앱의 메모리에 남아 앞 테스트가 끝낸 채로 남고, 쓰는 도구(`add_card`)가
 * 모델에 가지 않거나 토큰 없이 거절되는 장면에서는 테이프의 턴이 카드를 다시 만들지 못한다
 */
const seedCard = async (request: APIRequestContext): Promise<void> =>
{
    expect((await request.post(`${SAMPLE_APP_URL}/cards`, { data: { title: "우유 사기" } })).ok()).toBe(true);
};

test.describe("앱 연결", () =>
{
    test.describe.configure({ mode: "serial" });

    test("OAuth 로 지켜지는 본보기 앱을 앱 상세의 「내 연결」에서 시험용 인가 서버로 연결한 뒤 호출하면 테이프의 화면이 서고 화면의 도구가 토큰으로 호출되며, 철회되면 다시 연결하고, 연결을 끊으면 다시 막힌다", async ({ page, request }) =>
    {
        expect((await request.post("/api/apps", { data: SECURE })).status()).toBe(201);
        await request.delete("/api/apps/sample-todo/oauth");
        await request.delete("/api/apps/sample-todo/oauth?holder=me");

        try
        {
            // 앱 상세의 「내 연결」에서 인가 서버에 허용한 뒤 호출하면, 모델의 도구와 세션의 화면이 금고의 토큰으로 지켜지는 자리를 지난다
            await connectMine(page);
            await sendWithApp(page, PROMPT, "sample-todo");
            await idle(page);
            await expect(widgets(page)).toHaveCount(2);

            const boardView = viewOf(widgets(page).nth(0));

            await expect(boardView.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
            await expect(viewOf(widgets(page).nth(1)).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();

            // 화면의 단추가 호출한 도구(쓰는 도구라 cards.write 가 있어야 한다)가 토큰을 싣고 지켜지는 자리를 지난다
            const before = (await stats(request)).authorized.complete_card ?? 0;

            await pressInWidget(boardView.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }));
            await expect(boardView.getByRole("status")).toHaveText("「우유 사기」 카드를 끝냈어요.");
            expect((await stats(request)).authorized.complete_card ?? 0).toBe(before + 1);
            await page.screenshot({ path: test.info().outputPath("apps-oauth.png") });

            // 인가 서버가 토큰을 모두 철회하면 갱신이 거절되어 다시 연결해야 하고, 다시 연결하면 돌아온다
            await request.post(`${SAMPLE_APP_URL}/oauth/test/revoke`);
            await page.reload();
            await expect(widgets(page).nth(0).locator('[data-slot="app-connection"]')).toContainText("로그인 만료");
            await connectFromWidget(page, "다시 연결");
            await expect(viewOf(widgets(page).nth(0)).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();

            // 앱 상세의 「내 연결」에서 연결을 끊으면(연결은 사람마다만이다, 2026-11-18) 인가 서버에 철회를 알리고, 세션의 화면은 다시 막힌다
            const sessionPath = new URL(page.url()).pathname;
            const revokedBefore = (await stats(request)).revoked;
            await page.goto("/apps/sample-todo");
            await expect(myConnection(page)).toContainText("연결됨");
            await page.screenshot({ path: test.info().outputPath("apps-oauth-mine.png") });
            await disconnectMine(page);
            await expect(myConnection(page)).toContainText("미연결");
            expect((await stats(request)).revoked).toBe(revokedBefore + 1);

            await page.goto(sessionPath);
            await expect(widgets(page).nth(0)).toContainText("앱에 연결해 주세요.");
        }
        finally
        {
            await request.delete("/api/apps/sample-todo/oauth");
            await request.delete("/api/apps/sample-todo/oauth?holder=me");
            await request.post("/api/apps", { data: OPEN });
        }
    });

    test("섞인 인증의 앱은 연결 없이 화면이 서고, oauth2 도구와 도전(mcp/www_authenticate)을 실은 도구는 그 화면 아래에 연결을 맺는 길을 세우며, 앱 상세의 「내 연결」에서 맺으면 그 도구가 토큰으로 호출되고 연결한 계정의 이름이 선다", async ({ page, request }) =>
    {
        expect((await request.post("/api/apps", { data: MIXED })).status()).toBe(201);
        await request.delete("/api/apps/sample-todo/oauth");
        await request.delete("/api/apps/sample-todo/oauth?holder=me");

        try
        {
            // 전송은 열려 있어 연결 없이 모델의 도구와 화면 프레임이 지난다. 앞 테스트가 끝낸 카드를 끝내지 않은 카드로 되돌려 둔다
            await seedCard(request);
            await sendWithApp(page, PROMPT, "sample-todo");
            await idle(page);
            await expect(widgets(page)).toHaveCount(2);

            // ⚠ 보드(add_card)는 토큰 없이 거절되어 카드를 싣지 못한다. 카드는 목록 화면(list_cards, noauth)에 선다
            const board = widgets(page).nth(1);
            const boardView = viewOf(board);
            const connect = board.locator('[data-slot="app-widget-connect"]');

            await expect(boardView.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
            await expect(connect).toHaveCount(0);

            // 도전을 실은 도구(대화 읽기)는 401 과 같은 처리기를 지나 그 화면 아래에 연결을 맺는 길이 선다
            await pressInWidget(boardView.getByRole("button", { name: "대화 읽기" }));
            await expect(boardView.getByRole("status")).toHaveText("대화를 읽지 못했어요.");
            await expect(connect).toContainText("미연결");
            await expect(connect.getByRole("button", { name: "커넥터 열기" })).toBeVisible();

            // oauth2 만 적은 도구(끝내기)는 연결하지 않았으면 앱 서버에 보내지 않는다
            const before = (await stats(request)).authorized.complete_card ?? 0;

            await pressInWidget(boardView.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }));
            await expect(boardView.getByRole("status")).toHaveText("카드를 끝내지 못했어요.");
            expect((await stats(request)).authorized.complete_card ?? 0).toBe(before);
            await page.screenshot({ path: test.info().outputPath("apps-mixed-connect.png") });

            // 앱 상세의 「내 연결」에서 맺으면 같은 도구가 토큰을 싣고 호출된다
            await connectFromWidget(page, "연결하기", 1);

            const again = viewOf(widgets(page).nth(1));

            await pressInWidget(again.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }));
            await expect(again.getByRole("status")).toHaveText("「우유 사기」 카드를 끝냈어요.");
            expect((await stats(request)).authorized.complete_card ?? 0).toBe(before + 1);

            // 연결한 계정의 이름(openai/profile)이 「내 연결」에 선다
            await page.goto("/apps/sample-todo");
            await expect(myConnection(page)).toContainText("연결됨");
            await expect(myConnection(page)).toContainText("시험 사용자 계정");
            await page.screenshot({ path: test.info().outputPath("apps-mixed-mine.png") });
        }
        finally
        {
            await request.delete("/api/apps/sample-todo/oauth");
            await request.delete("/api/apps/sample-todo/oauth?holder=me");
            await request.post("/api/apps", { data: OPEN });
        }
    });

    test("범위가 모자란 연결은 그 도구만 막히고 같은 연결의 다른 도구는 그대로 호출되며, 「권한 더 받기」로 범위를 받으면 막힌 도구가 다시 호출된다", async ({ page, request }) =>
    {
        expect((await request.post("/api/apps", { data: MIXED })).status()).toBe(201);
        await request.delete("/api/apps/sample-todo/oauth");
        await request.delete("/api/apps/sample-todo/oauth?holder=me");

        const mine = myConnection(page);

        try
        {
            // 앱 상세의 「내 연결」에서 보기만 허락해 cards.read 만 받는다
            await page.goto("/apps/sample-todo");
            await page.getByRole("button", { name: "할 일 카드 연결하기", exact: true }).click();
            await expect(page.getByRole("heading", { name: "할 일 카드에 연결할까요?" })).toBeVisible();
            await page.getByRole("button", { name: "보기만 허락" }).click();
            await expect(page).toHaveURL(/\/apps\/sample-todo\?app-connect=sample-todo%3Aconnected$/);
            await expect(mine).toContainText("연결됨");

            // cards.read 만 받은 연결이다. 쓰는 도구(add_card)는 막혔다고 적혀 있으면 모델에 가지 않고, 아니면 앱이 거절해 보드가 카드를 싣지 못한다.
            // 어느 쪽이든 카드는 마지막 화면(목록, list_cards)에 선다
            await seedCard(request);
            await sendWithApp(page, PROMPT, "sample-todo");
            await idle(page);

            const board = widgets(page).last();
            const boardView = viewOf(board);
            const connect = board.locator('[data-slot="app-widget-connect"]');
            const before = (await stats(request)).authorized.complete_card ?? 0;

            // cards.write 를 적은 도구(끝내기)는 앱에 보내지 않고, 연결은 연결됨 그대로 권한 더 받기로 가는 길이 선다
            await pressInWidget(boardView.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }));
            await expect(boardView.getByRole("status")).toHaveText("카드를 끝내지 못했어요.");
            expect((await stats(request)).authorized.complete_card ?? 0).toBe(before);
            await expect(connect).toContainText("연결됨");
            await expect(connect).toContainText("권한이 더 있어야 쓸 수 있는 기능이 있어요.");

            // 같은 연결의 다른 도구(대화 읽기)는 그대로 토큰으로 호출된다
            await pressInWidget(boardView.getByRole("button", { name: "대화 읽기" }));
            await expect(boardView.getByRole("status")).toContainText("대화에서 메시지");
            await page.screenshot({ path: test.info().outputPath("apps-scope-blocked.png") });

            // 「권한 더 받기」는 맺는 자리로 가고, 그 자리의 단추가 받은 범위와 모자란 범위를 합쳐 다시 인가한다
            const sessionPath = new URL(page.url()).pathname;

            await connect.getByRole("button", { name: "권한 더 받기" }).click();
            await expect(page).toHaveURL(/\/apps\/sample-todo$/);
            await expect(mine).toContainText("권한이 더 있어야 쓸 수 있는 기능이 있어요.");
            await mine.getByRole("button", { name: "할 일 카드 권한 더 받기", exact: true }).click();
            await expect(page.getByText("카드를 보고 만들 수 있게 돼요.", { exact: false })).toBeVisible();
            await page.getByRole("button", { name: "허용", exact: true }).click();
            await expect(page).toHaveURL(/\/apps\/sample-todo\?app-connect=sample-todo%3Aconnected$/);
            await expect(mine.getByRole("button", { name: "할 일 카드 권한 더 받기", exact: true })).toHaveCount(0);

            // 범위를 받았으니 막혔던 도구가 다시 호출된다
            await page.goto(sessionPath);

            const again = viewOf(widgets(page).last());

            await pressInWidget(again.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }));
            await expect(again.getByRole("status")).toHaveText("「우유 사기」 카드를 끝냈어요.");
            expect((await stats(request)).authorized.complete_card ?? 0).toBe(before + 1);
        }
        finally
        {
            await request.delete("/api/apps/sample-todo/oauth");
            await request.delete("/api/apps/sample-todo/oauth?holder=me");
            await request.post("/api/apps", { data: OPEN });
        }
    });
});
