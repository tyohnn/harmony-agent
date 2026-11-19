import { expect, test, type APIRequestContext, type Frame, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { appWidgets, debugMode, idle, sendWithApp, transcript } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 7단계(App SDK v0)의 완료 조건. 본보기 앱「할 일 카드」를 설치해 배포에 붙이고, 그 앱을 호출한 테이프(`recordings/app-cards`)로 턴을 실행한다.
 *
 * ⚠ 본보기 앱은 Playwright 가 창과 함께 띄운다(`playwright.config.ts`). 테이프는 도구를 진짜로 돌려 모델이 호출한 `add_card` 가 그 서버에
 *    카드를 만들고, 화면은 그 답으로 선다. 카드는 그 프로세스의 메모리에 있어 함께 실행되는 e2e 의 카드도 보인다.
 * ⚠ 화면이 다시 떴는지는 iframe 의 창에 표시를 남겨 두고 본다. 다시 뜨면 문서가 새로 서서 표시가 사라지고, 요소가 바뀌면 그 창을
 *    더는 읽지 못한다.
 * ⚠ 단언한 글과 수치는 테이프 `recordings/app-cards`(두 턴)에서 왔다. 다시 뜨면 새 테이프에 맞춰 고친다.
 * ⚠ 화면은 다른 출처의 샌드박스 프록시 iframe 안의 안쪽 iframe 에 선다(7b). 화면의 문서는 두 겹 아래에 있다.
 * ⚠ 읽기 API 는 그 앱의 도구가 호출된 턴만 돌려준다. 테이프의 둘째 턴(화면이 보낸 메시지)은 앱의 도구를 호출하지 않아서, 앱이 읽은
 *    마지막 사용자 메시지는 첫 메시지이다.
 * ⚠ 본보기 앱(SDK 2.x 서버)은 MCP 요청마다 SDK 가 선택한 시대를 센다(`GET /protocols`). 커널이 2026-07-28 로 붙고 옛 시대(`initialize`)로
 *    돌아가지 않았는지를 그 수로 잰다. 함께 실행되는 다른 e2e 도 커널을 거쳐 같은 앱을 호출하므로, 옛 시대의 수는 그대로인지만 본다.
 */
const PROMPT = "할 일 카드 앱으로 「우유 사기」 카드를 만들고, 카드 목록을 화면으로 보여 줘";
const FOLLOW_UP = "남은 할 일을 한 줄로 정리해 줘";

const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    webhook: { url: `${SAMPLE_APP_URL}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    // ⚠ 9단계의 e2e(`app-permissions.spec.ts`)와 같은 매니페스트다. 매니페스트만 보낸 설치는 동의를 바꾸지 않고, 그 테스트는 대화 읽기를 켜 둔다
    permissions: ["conversation.read", "memory.read", "memory.write", "drive.read", "drive.write", "notify", "schedule"],
};

type Marked = Window & { e2eMark?: string };

const widgets = (page: Page): Locator => appWidgets(page);

/** 화면의 문서. 샌드박스 프록시(바깥 iframe) 안의 안쪽 iframe 이다 */
const viewOf = (widget: Locator): FrameLocator => widget.locator("iframe").contentFrame().locator("iframe").contentFrame();

const frameOf = async (widget: Locator): Promise<Frame> =>
{
    const proxy = await (await widget.locator("iframe").elementHandle())?.contentFrame();
    const frame = proxy?.childFrames()[0];

    if (frame === undefined)
    {
        throw new Error("화면의 iframe 을 찾지 못했다");
    }

    return frame;
};

const mark = async (frame: Frame, value: string): Promise<void> =>
{
    await frame.evaluate((given) =>
    {
        (window as Marked).e2eMark = given;
    }, value);
};

const markOf = async (frame: Frame): Promise<string | undefined> => frame.evaluate(() => (window as Marked).e2eMark);

/** 본보기 앱이 MCP 요청마다 센 시대(`modern` 은 2026-07-28, `legacy` 는 그 전)와 `MCP-Protocol-Version` 머리의 버전 */
const protocols = async (request: APIRequestContext): Promise<{ readonly modern: number; readonly legacy: number; readonly versions: Readonly<Record<string, number>> }> =>
    (await request.get(`${SAMPLE_APP_URL}/protocols`)).json();

/** 「이벤트와 훅」 사이드 패널을 연다. 그 세션에 낸 이벤트가 줄마다 선다 */
const openEventLog = async (page: Page): Promise<Locator> =>
{
    await page.getByRole("button", { name: "세션 메뉴" }).click();
    await page.getByRole("menuitem", { name: "트랜스크립트 보기" }).hover();
    await page.getByRole("menuitem", { name: "이벤트와 훅" }).click();

    return page.getByRole("region", { name: "이벤트", exact: true });
};

test.describe("앱", () =>
{
    test.beforeAll(async ({ request }) =>
    {
        const installed = await request.post("/api/apps", { data: MANIFEST });

        expect(installed.status()).toBe(201);
    });

    test("본보기 앱의 화면이 MCP Apps 와 window.openai 두 방식으로 대화 안에 서고, 화면의 단추가 도구를 호출하고 말을 보내며, 상태를 저장해도 다시 뜨지 않고, 앱은 웹훅을 받으며, 커널은 앱 서버를 MCP 2026-07-28 로 호출한다", async ({ page, request }) =>
    {
        const eras = await protocols(request);

        // ⚠ 고객 모드에서 사이드 패널을 처음 열면 앱 화면이 다시 뜨는 알려진 버그가 있다(docs/findings.md, 2026-11-17). 고칠 때까지 레일이 칸을 잡는 디버그 모드로 잰다
        await debugMode(page);
        await sendWithApp(page, PROMPT, "sample-todo");
        await idle(page);

        const sessionId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
        const board = widgets(page).nth(0);
        const list = widgets(page).nth(1);

        // 두 방식: add_card 는 MCP Apps 의 프레임(ui.resourceUri), list_cards 는 ChatGPT 의 프레임(openai/outputTemplate)만 적었다
        await expect(widgets(page)).toHaveCount(2);
        await expect(board).toHaveAttribute("data-flavor", "mcp-app");
        await expect(list).toHaveAttribute("data-flavor", "openai");

        const boardView = viewOf(board);
        const listView = viewOf(list);

        await expect(boardView.locator("html")).toHaveAttribute("data-active", "mcp");
        await expect(listView.locator("html")).toHaveAttribute("data-active", "openai");
        await expect(boardView.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
        await expect(listView.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
        // 기능을 마칠 때 남기는 화면 사진이다. `test-results/` 의 이 테스트 자리에 남는다
        await page.screenshot({ path: test.info().outputPath("apps.png") });

        const boardFrame = await frameOf(board);
        const listFrame = await frameOf(list);

        await mark(boardFrame, "board");
        await mark(listFrame, "list");

        // 화면의 단추가 앱의 도구를 모델 없이 호출하고 그 답을 그린다. 끝낸 카드는 화면 상태로 저장된다
        const saved = page.waitForResponse((response) => response.url().includes("/widgets/") && response.request().postData()?.includes("\"state\"") === true);

        await boardView.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }).click();
        await expect(boardView.getByRole("status")).toHaveText("「우유 사기」 카드를 끝냈어요.");
        await expect(boardView.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝냄" })).toBeDisabled();
        expect((await saved).status()).toBe(204);

        // 화면 프레임과 화면의 도구를 호출하는 동안 커널은 2026-07-28 로 붙었고, 옛 시대로 돌아간 요청은 없다
        const served = await protocols(request);

        expect(served.modern).toBeGreaterThan(eras.modern);
        expect(served.versions["2026-07-28"] ?? 0).toBeGreaterThan(eras.versions["2026-07-28"] ?? 0);
        expect(served.legacy).toBe(eras.legacy);

        // 화면만 호출하는 도구(visibility: app)가 창이 실어 준 키로 읽기 API 를 호출해 대화를 읽는다
        await boardView.getByRole("button", { name: "대화 읽기" }).click();
        await expect(boardView.getByRole("status")).toContainText(`· ${PROMPT}`);

        // 저장한 상태가 DB 를 지나 이벤트(app.state)로 돌아와 대화를 다시 접어도 화면은 다시 뜨지 않는다
        const log = await openEventLog(page);

        await expect(log.locator('li[data-kind="app.state"]')).toHaveCount(1);
        await expect(log.locator('li[data-kind="app.context"]')).toHaveCount(1);
        expect(await markOf(boardFrame)).toBe("board");
        expect(await markOf(listFrame)).toBe("list");

        // window.openai 화면의 단추가 사람 대신 말을 보낸다. 새 턴의 이벤트가 와도 두 화면은 다시 뜨지 않는다
        await listView.getByRole("button", { name: "정리 부탁하기" }).click();
        await expect(listView.getByRole("status")).toHaveText("정리를 부탁했어요.");
        await expect(transcript(page).getByText(FOLLOW_UP, { exact: true })).toBeVisible();
        await idle(page);
        expect(await markOf(boardFrame)).toBe("board");
        expect(await markOf(listFrame)).toBe("list");
        await expect(boardView.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝냄" })).toBeDisabled();

        // 크게 보기는 화면이 받는다고 적은 방식만 단추로 세운다(본보기 앱은 셋 다 적었다)
        await boardView.getByRole("button", { name: "크게 보기" }).click();

        const overlay = page.locator('[data-slot="app-widget-overlay"]');

        await expect(overlay).toHaveAttribute("data-mode", "fullscreen");
        await expect(overlay.getByRole("button", { name: "작은 창" })).toBeVisible();
        await expect(overlay.getByRole("button", { name: "크게 보기" })).toHaveCount(0);
        await overlay.getByRole("button", { name: "닫기" }).click();
        await expect(overlay).toHaveCount(0);

        // 앱은 DB 에 이벤트가 적힐 때 번호와 종류만 실은 웹훅을 받고, 턴이 끝나면 읽기 API 로 대화를 읽는다
        const counted = async (): Promise<{ counts: Record<string, number>; reads: number; scope: string | null; lastUser: string | null }> =>
            (await request.get(`${SAMPLE_APP_URL}/events?session=${sessionId}`)).json();

        await expect.poll(async () => (await counted()).counts).toEqual({ "session.started": 1, "app.tool_called": 2, "session.turn_finished": 2 });
        await expect.poll(async () => (await counted()).reads).toBeGreaterThanOrEqual(2);
        expect(await counted()).toMatchObject({ scope: "turns", lastUser: PROMPT });
    });
});
