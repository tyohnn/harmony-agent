import { expect, test, type Browser, type Frame, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { COLLEAGUE, SEED_PASSWORD } from "./auth";
import { appWidgets, attachApp, composer, deploy, idle, sendWithApp, transcript } from "./helpers";
import { E2E_PORT, SAMPLE_APP_URL } from "./ports";

/**
 * 7b-1 의 화면: 다른 출처의 샌드박스, ChatGPT 의 모달 · 파일 API, 도구가 끝난 뒤의 글. 7단계와 같은 앱의 테이프
 * `recordings/app-cards` 의 첫 차례로 돈다.
 *
 * ⚠ 화면의 출처는 `<이름>.sandbox.localhost:<창의 포트>` 다. MCP Apps 틀은 `ui.domain` 을 적어 그 주소에서 지은 이름을, ChatGPT 틀은
 *    적지 않아 앱 번호로 지은 이름(`app--sample-todo`)을 받는다.
 * ⚠ 화면의 문서는 프록시(바깥 iframe) 안의 안쪽 iframe 이다.
 */
const PROMPT = "할 일 카드 앱으로 「우유 사기」 카드를 만들고, 카드 목록을 화면으로 보여 줘";

/** 테이프(`recordings/comment-call`)의 첫 말과 댓글. 시나리오와 같은 글이어야 테이프와 짝지어진다 */
const TAPED_PROMPT = "설치한 할 일 카드 앱(sample-todo)의 도구로 「우유 사기」 카드를 만들고 카드 목록을 화면으로 보여 줘. 작업 폴더의 파일은 쓰지 마";
const TAPED_COMMENT = "@하모니 이 카드는 무슨 일이야? 한 줄로 답해 줘";

const MANIFEST = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${SAMPLE_APP_URL}/mcp` },
    webhook: { url: `${SAMPLE_APP_URL}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read"],
};

const BOARD_ORIGIN = `http://sample-todo-example-com--sample-todo.sandbox.localhost:${E2E_PORT}`;
const LIST_ORIGIN = `http://app--sample-todo.sandbox.localhost:${E2E_PORT}`;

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

const frameOf = async (widget: Locator): Promise<Frame> =>
{
    const frame = (await (await widget.locator("iframe").elementHandle())?.contentFrame())?.childFrames()[0];

    if (frame === undefined)
    {
        throw new Error("화면의 iframe 을 찾지 못했다");
    }

    return frame;
};

/** 첫 말을 보내고 두 화면이 선 뒤의 세션 번호 */
const open = async (page: Page): Promise<string> =>
{
    await sendWithApp(page, PROMPT, "sample-todo");
    await idle(page);
    await expect(widgets(page)).toHaveCount(2);
    await expect(viewOf(widgets(page).nth(1)).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();

    return new URL(page.url()).pathname.split("/").at(-1) ?? "";
};

test.describe("앱 화면 7b", () =>
{
    test.beforeAll(async ({ request }) =>
    {
        expect((await request.post("/api/apps", { data: MANIFEST })).status()).toBe(201);
    });

    test("화면은 앱마다 다른 출처의 샌드박스 프록시 안에 서서 제 출처의 localStorage 를 쓰고, 제 출처로 요청을 보내며, 창의 쿠키와 문서와 API 에 닿지 못한다", async ({ page, request, baseURL }) =>
    {
        await page.context().addCookies([{ name: "host_secret", value: "1", url: baseURL ?? "" }]);
        await open(page);

        const board = widgets(page).nth(0);
        const list = widgets(page).nth(1);

        await expect(board.locator("iframe")).toHaveAttribute("src", new RegExp(`^${BOARD_ORIGIN.replace(/\./g, "\\.")}/sandbox\\?t=`));
        await expect(list.locator("iframe")).toHaveAttribute("src", new RegExp(`^${LIST_ORIGIN.replace(/\./g, "\\.")}/sandbox\\?t=`));
        await expect(board.locator("iframe")).toHaveAttribute("allow", "clipboard-write");

        const view = await frameOf(board);

        expect(await view.evaluate(() => window.location.origin)).toBe(BOARD_ORIGIN);
        expect(await view.evaluate(() =>
        {
            window.localStorage.setItem("e2e", "저장했어요");

            return window.localStorage.getItem("e2e");
        })).toBe("저장했어요");
        expect(await view.evaluate(() => document.cookie)).not.toContain("host_secret");
        expect(await view.evaluate(() =>
        {
            try
            {
                return window.top?.document.title ?? "없음";
            }
            catch
            {
                return "막힘";
            }
        })).toBe("막힘");

        // 화면이 보낸 요청에는 Origin: null 이 아니라 화면의 출처가 실린다
        await viewOf(board).getByRole("button", { name: "출처 확인" }).click();
        await expect(viewOf(board).getByRole("status")).toHaveText(`출처 · ${BOARD_ORIGIN}`);

        // 다른 앱 · 다른 틀의 화면은 저장소를 나눠 쓰지 않는다
        expect(await (await frameOf(list)).evaluate(() => window.localStorage.getItem("e2e"))).toBeNull();

        // 화면의 출처로 온 요청은 창의 API 에 닿지 못하고, 창의 출처로 온 프록시 요청은 받지 않는다
        expect((await request.get("/api/sessions", { headers: { host: `app--sample-todo.sandbox.localhost:${E2E_PORT}` } })).status()).toBe(404);
        expect((await request.get("/sandbox")).status()).toBe(404);
    });

    test("window.openai.requestModal 이 대화 위에 같은 앱의 화면을 모달로 띄우고, 화면의 requestClose 와 창의 닫기 단추가 모달을 닫는다", async ({ page }) =>
    {
        await open(page);

        const list = viewOf(widgets(page).nth(1));
        const modal = page.locator('[data-slot="app-widget-modal"]');
        // ⚠ 모달은 목록의 첫 카드를 연다. 테이프는 도구를 진짜로 돌려 앱 서버에 함께 도는 e2e 의 카드도 있으니, 목록의 첫 카드와 견준다
        const first = (await list.getByRole("listitem").first().getByRole("button").first().textContent()) ?? "";

        await list.getByRole("button", { name: "자세히 보기" }).click();
        await expect(modal).toBeVisible();

        const inside = viewOf(modal);

        await expect(inside.getByRole("heading")).toHaveText(`자세히 보는 중이에요 · ${first}`);
        await inside.getByRole("button", { name: "닫기" }).click();
        await expect(modal).toHaveCount(0);

        await list.getByRole("button", { name: "자세히 보기" }).click();
        await expect(modal).toBeVisible();
        await modal.getByRole("button", { name: "닫기" }).last().click();
        await expect(modal).toHaveCount(0);
    });

    test("화면이 올린 파일은 세션의 첨부에 서고, getFileDownloadUrl 의 주소는 서버가 서명해 짧게 살며, 파일 칸이 있는 도구는 서버가 채운 주소로 그 파일을 읽는다", async ({ page, request }) =>
    {
        const sessionId = await open(page);
        const view = viewOf(widgets(page).nth(1));
        const status = view.getByRole("status");

        await view.locator("#upload").setInputFiles({ name: "memo.txt", mimeType: "text/plain", buffer: Buffer.from("우유 사기 메모") });
        await expect(status).toHaveText("「memo.txt」 파일을 읽었어요 · 20바이트");

        const fileId = (await status.getAttribute("data-file-id")) ?? "";
        const url = (await status.getAttribute("data-download-url")) ?? "";

        // 첨부: 작업 폴더의 .attachments/ 와 세션의 파일 목록에 선다
        expect(JSON.stringify(await (await request.get(`/api/sessions/${sessionId}/files`)).json())).toMatch(/\.attachments\/[^"]*memo\.txt/);
        expect((await (await request.get(`/api/sessions/${sessionId}/attachments`)).json()).files).toContainEqual(expect.objectContaining({ fileId, fileName: "memo.txt", mimeType: "text/plain", source: "widget" }));

        // 서명한 주소는 내려받기로 열리고, 서명을 바꾸면 받지 못한다
        expect(url).toContain(`/api/files/${fileId}?`);

        const download = await request.get(url);

        expect(download.status()).toBe(200);
        expect(await download.text()).toBe("우유 사기 메모");
        expect(download.headers()["content-disposition"]).toContain("attachment");

        const forged = new URL(url);

        forged.searchParams.set("signature", "forged");
        expect((await request.get(forged.toString())).status()).toBe(403);
        forged.searchParams.set("expires", "1");
        expect((await request.get(forged.toString())).status()).toBe(403);
    });

    test("대화 · 곁칸 · 크게 보기 · 작은 창 사이를 오가도 화면의 iframe 이 다시 뜨지 않고, 곁칸에 선 동안 대화와 입력칸을 그대로 쓰며, 곁칸을 닫으면 화면은 대화로 레일은 제자리로 돌아온다 — iframe 이 다시 뜨는지와 레이아웃은 브라우저에서만 보인다", async ({ page }) =>
    {
        await open(page);

        // 화면의 창에 표시를 남긴다. 화면이 다시 뜨면 표시가 사라진다
        const view = await frameOf(widgets(page).nth(1));
        const marked = async (): Promise<unknown> => view.evaluate(() => (window as Window & { e2eMark?: string }).e2eMark);

        await view.evaluate(() =>
        {
            (window as Window & { e2eMark?: string }).e2eMark = "kept";
        });
        await viewOf(widgets(page).nth(1)).getByRole("button", { name: "크게 보기" }).click();

        const overlay = page.locator('[data-slot="app-widget-overlay"]');

        await expect(overlay).toHaveAttribute("data-mode", "fullscreen");
        // 대화에서 층으로 옮겨도 같은 iframe 이다(2026-11-11)
        await expect(viewOf(overlay).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
        expect(await marked()).toBe("kept");

        await overlay.getByRole("button", { name: "옆에 열기" }).click();

        const panel = page.getByRole("region", { name: "앱 화면" });

        await expect(overlay).toHaveAttribute("data-mode", "panel");
        await expect(panel.getByRole("heading", { name: "할 일 카드" })).toBeVisible();
        expect(await marked()).toBe("kept");

        // 층의 화면은 곁칸의 빈 자리 위에 선다
        const slot = await panel.locator('[data-slot="widget-stage-panel"]').boundingBox();
        const shown = await overlay.boundingBox();

        expect(shown).not.toBeNull();
        expect(Math.abs((shown?.x ?? 0) - (slot?.x ?? -100))).toBeLessThanOrEqual(1);
        expect(Math.abs((shown?.width ?? 0) - (slot?.width ?? -100))).toBeLessThanOrEqual(1);

        // 곁칸에 선 동안 대화의 입력칸은 가려지지 않는다
        await composer(page).fill("곁칸 옆에서 써요");
        await expect(composer(page)).toHaveValue("곁칸 옆에서 써요");

        // 곁칸의 머리에 틀의 도구가 서고, 작은 창으로 옮겨도 다시 뜨지 않는다
        await panel.getByRole("button", { name: "작은 창" }).click();
        await expect(overlay).toHaveAttribute("data-mode", "pip");
        await expect(panel).toHaveCount(0);
        expect(await marked()).toBe("kept");

        await overlay.getByRole("button", { name: "옆에 열기" }).click();
        await expect(overlay).toHaveAttribute("data-mode", "panel");
        expect(await marked()).toBe("kept");

        await panel.getByRole("button", { name: "닫기" }).click();
        await expect(overlay).toHaveCount(0);
        await expect(widgets(page).nth(1)).toHaveAttribute("data-mode", "inline");
        expect(await marked()).toBe("kept");
        await expect(page.getByRole("region", { name: "세션 정보" })).toBeVisible();
    });

    test("댓글을 켜고 카드를 눌러 남기면 그 자리에 핀이 서고(같은 세션을 연 다른 탭에도 새로고침 없이 선다) 「댓글」 목록에 줄이 서며, 핀을 눌러 답하고, 해결하면 핀과 줄이 빠졌다가 「해결한 댓글 보기」로 다시 선다 — 다른 출처 iframe 안의 핀과 누름, 칸의 위치, 탭 사이의 갱신은 브라우저에서만 보인다", async ({ page }) =>
    {
        await open(page);

        // 같은 세션을 연 두 번째 탭(6단계): 새로고침하지 않아도 남긴 댓글의 핀이 선다
        const second = await page.context().newPage();

        await second.goto(page.url());
        await expect(viewOf(widgets(second).nth(1)).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
        // ⚠ 핀은 댓글 모드를 켠 동안만 화면에 보낸다(2a). 두 번째 탭도 대화 안 도구 줄에서 켜 둔다
        await widgets(second).nth(1).getByRole("toolbar").getByRole("button", { name: "댓글", exact: true }).click();
        await page.bringToFront();
        await viewOf(widgets(page).nth(1)).getByRole("button", { name: "크게 보기" }).click();

        const overlay = page.locator('[data-slot="app-widget-overlay"]');
        const view = viewOf(overlay);
        const card = view.getByRole("listitem").filter({ hasText: "우유 사기" });

        await expect(card).toBeVisible();
        await overlay.getByRole("button", { name: "댓글", exact: true }).click();

        const list = overlay.getByRole("region", { name: "댓글", exact: true });

        await expect(list).toContainText("아직 댓글이 없어요");

        // 댓글 모드에서 카드를 누르면 화면 본래의 누름 대신 그 곁에 댓글 칸이 뜬다
        const box = await card.boundingBox();

        await card.click({ position: { x: 20, y: 10 } });

        const draft = overlay.getByRole("region", { name: "새 댓글", exact: true });

        await expect(draft).toBeVisible();

        const at = await draft.boundingBox();
        const frame = await overlay.locator('[data-slot="comment-layer"]').boundingBox();

        expect(Math.abs((at?.y ?? 0) - ((box?.y ?? 0) + (box?.height ?? 0) + 8))).toBeLessThanOrEqual(4);
        expect(at?.x ?? 0).toBeGreaterThanOrEqual(frame?.x ?? 0);

        const body = `카드 이름을 바꿔 주세요 ${crypto.randomUUID().slice(0, 6)}`;

        await draft.getByRole("textbox").fill(body);
        await draft.getByRole("button", { name: "댓글 남기기" }).click();

        // 남기면 스레드 칸이 열리고, 화면 안 그 자리에 핀이 선다
        const thread = overlay.getByRole("region", { name: "이 자리의 댓글" });

        await expect(thread).toBeVisible();

        const pin = view.locator("[data-os-pin]");

        await expect(pin).toHaveCount(1);
        await second.bringToFront();
        await expect(viewOf(widgets(second).nth(1)).locator("[data-os-pin]")).toHaveCount(1);
        await second.close();
        await page.bringToFront();
        await thread.getByRole("textbox", { name: "답글", exact: true }).fill("「우유 두 통」은 어때요?");
        await thread.getByRole("button", { name: "답글 남기기" }).click();
        await expect(thread).toContainText("「우유 두 통」은 어때요?");
        await thread.getByRole("button", { name: "닫기" }).click();

        // 「전체 댓글」에 줄이 서고, 핀을 누르면 그 스레드가 다시 열린다
        await expect(list.getByRole("listitem").filter({ hasText: body })).toContainText("답글 1개");
        await pin.click();
        await expect(thread).toBeVisible();

        // 해결하면 핀과 줄이 빠지고, 「해결됨 표시」를 켜면 줄이 다시 선다
        await thread.getByRole("button", { name: "해결로 표시" }).click();
        await expect(pin).toHaveCount(0);
        await expect(list.getByRole("listitem").filter({ hasText: body })).toHaveCount(0);
        await list.getByRole("button", { name: "댓글 걸러 보기" }).click();
        await page.getByRole("menuitemcheckbox", { name: "해결한 댓글 보기" }).click();
        await page.keyboard.press("Escape");
        await expect(list.getByRole("listitem").filter({ hasText: body })).toHaveAttribute("data-resolved", "true");

        // 댓글을 끄면 카드를 눌러도 칸이 뜨지 않는다
        await overlay.getByRole("button", { name: "댓글", exact: true }).click();
        await card.click({ position: { x: 20, y: 10 } });
        await expect(draft).toHaveCount(0);
    });

    test("댓글에 @하모니 를 적어 남기면 대화에 발췌와 함께 말이 서고, 답이 오면 스레드에 「하모니 · 김지수 님이 불러서」 답이 선다 — 테이프로 재생", async ({ page }) =>
    {
        // ⚠ 시나리오 `recordings/comment-call` 을 「하모니」라는 새 배포 · Haiku 5.5 · 자동으로 떴다. 배포의 세션은 붙인 앱만 싣는다
        const deployment = await deploy(page.request, "하모니");

        await attachApp(page.request, deployment, "sample-todo");
        await page.goto(`/sessions?instance=${deployment}`);
        // 받는 이가 그 배포로 정해진 뒤에 고른다. 목록이 늦게 읽히면 고른 모델이 풀리고 보낼 배포가 비어 있다
        await expect(page.locator('[data-slot="first-message"]')).toHaveAttribute("data-recipient", deployment);
        await page.getByRole("button", { name: "모델과 노력" }).click();
        await page.getByRole("menuitem", { name: "Haiku 5.5" }).click();
        await page.getByRole("button", { name: "권한 방식" }).click();
        await page.getByRole("menuitem", { name: /^자동/ }).click();
        await composer(page).fill(TAPED_PROMPT);
        await composer(page).press("Enter");
        await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/);
        await idle(page);
        await expect(widgets(page)).toHaveCount(2);

        await viewOf(widgets(page).nth(1)).getByRole("button", { name: "크게 보기" }).click();

        const overlay = page.locator('[data-slot="app-widget-overlay"]');
        const card = viewOf(overlay).getByRole("listitem").filter({ hasText: "우유 사기" }).first();

        await expect(card).toBeVisible();
        await overlay.getByRole("button", { name: "댓글", exact: true }).click();
        await card.click({ position: { x: 20, y: 10 } });

        // 「@하」까지 적으면 이 대화의 에이전트를 채우는 단추가 선다
        const draft = overlay.getByRole("region", { name: "새 댓글", exact: true });

        await draft.getByRole("textbox").fill("@하");
        await draft.getByRole("group", { name: "부를 수 있는 에이전트" }).getByRole("button", { name: "@하모니" }).click();
        await expect(draft.getByRole("textbox")).toHaveValue("@하모니 ");
        await draft.getByRole("textbox").pressSequentially(TAPED_COMMENT.slice("@하모니 ".length));
        await draft.getByRole("button", { name: "댓글 남기기" }).click();

        const thread = overlay.getByRole("region", { name: "이 자리의 댓글" });

        await expect(thread).toContainText("하모니 · 김지수 님이 불러서");
        await expect(thread).toContainText("「우유 사기」는 아직 끝내지 않은 할 일 카드로, 우유를 사야 한다는 메모입니다.");
        await expect(transcript(page)).toContainText(TAPED_COMMENT);
        await expect(transcript(page)).toContainText("화면(앱이 알려 준 이름): 「할 일 카드」");
    });

    test("화면의 「공유」에서 조직에 공유하고 링크를 복사하면, 다른 구성원(이서연)이 그 링크로 보기만 하는 화면을 보고, 공유를 끝내면 404 다 — 다른 출처 iframe 의 읽기 전용 화면은 브라우저에서만 보인다", async ({ page, browser }) =>
    {
        // ⚠ 이 화면은 「나」의 DM 에 섰다. DM 의 화면이라 공유하려면 한 번 더 확인한다
        await open(page);
        await viewOf(widgets(page).nth(1)).getByRole("button", { name: "크게 보기" }).click();

        const overlay = page.locator('[data-slot="app-widget-overlay"]');

        await overlay.getByRole("button", { name: "공유", exact: true }).click();

        const dialog = page.locator('[data-slot="widget-share"]');

        await dialog.getByRole("button", { name: "조직에 공유하기" }).click();
        await expect(dialog.locator('[data-slot="share-widen"]')).toHaveText("이 대화를 볼 수 없는 조직 멤버도 이 화면을 볼 수 있어요.");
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

        // 드라이브 겹의 「공유한 화면」 목록에는 서지 않는다. 동료가 볼 수 없는 DM 의 공유라 링크로만 열린다(5단계)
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

    test("공유한 화면의 공개 링크를 켜면 로그인하지 않은 브라우저가 /p/<열쇠> 로 앱 이름과 날짜만 단 보기만 하는 화면을 보고, 그 쪽은 noindex · no-referrer 이며, 끄거나 조직 소유자가 「공개 링크 허용」을 끄면 404 다 — 로그인 관문을 지나지 않는 쪽과 머리는 브라우저에서만 보인다", async ({ page, browser }) =>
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

        // ⚠ DM 의 화면이라 조직 공유와 공개 링크 모두 한 번 더 확인한다
        await dialog.getByRole("button", { name: "조직에 공유하기" }).click();
        await dialog.getByRole("button", { name: "그래도 공유하기" }).click();
        await section.getByRole("button", { name: "공개 링크 만들기" }).click();
        await expect(section.locator('[data-slot="public-widen"]')).toHaveText("이 대화를 볼 수 없는 사람도 이 화면을 볼 수 있어요.");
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
        await settings.getByRole("alertdialog").getByRole("button", { name: "막기" }).click();
        await expect(allow).not.toBeChecked();
        await stranger.goto(again);
        await expect(stranger.getByText("이 링크로는 화면을 찾을 수 없어요.", { exact: false })).toBeVisible();
        await stranger.context().close();
        await page.keyboard.press("Escape");
        await tools.getByRole("button", { name: "공유", exact: true }).click();
        await expect(section).toContainText("조직 소유자가 공개 링크를 막아 두었어요.");
        await expect(section.getByRole("button", { name: "공개 링크 만들기" })).toHaveCount(0);
        await allow.click();
        await expect(allow).toBeChecked();
        await settings.close();
        await page.keyboard.press("Escape");

        // 만든 사람의 「공유한 화면」 목록에는 그 줄이 「대화 보기」와 함께 서고, 「공유 끝내기」는 확인 창을 거친다(5단계)

        await page.goto("/drive/shares");

        const row = page.getByRole("list", { name: "공유한 화면 목록" }).locator(`[data-share="${shareId}"]`);

        await expect(row.getByRole("button", { name: "할 일 카드 대화 보기" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("drive-shares.png") });
        await row.getByRole("button", { name: "할 일 카드 공유 끝내기" }).click();
        await page.getByRole("alertdialog").getByRole("button", { name: "공유 끝내기" }).click();
        await expect(row).toHaveCount(0);
    });

    test("앱 도구가 끝난 줄은 도구 설명의 openai/toolInvocation/invoked 글로 선다", async ({ page }) =>
    {
        await open(page);
        // ⚠ 묶음은 설 때 도는 호출이 있으면 펴진 채로 선다. 테이프는 도구를 진짜로 돌려 차례 가운데 서므로, 다시 읽어 끝난 묶음으로 세운다
        await page.reload();

        const group = transcript(page).locator('[data-slot="tool-calls"]').first();

        await group.locator("button").first().click();
        await expect(group.getByText("카드를 만들었어요", { exact: true })).toBeVisible();
    });
});
