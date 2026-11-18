import { expect, test, type APIRequestContext, type FrameLocator, type Locator, type Page } from "@playwright/test";

import { appWidgets, idle, openProjectWithTeam, openTeamDetails, sendWithApp } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 7b-2 의 완료 조건. OAuth 로 지켜지는 본보기 앱(`/secure/mcp`)을 본보기 앱의 시험용 인가 서버로 연결하고, 앱의 테이프(`recordings/app-cards`)로
 * 턴을 실행한다.
 *
 * ⚠ 앱 번호는 `sample-todo` 다. 테이프의 도구(`mcp__sample-todo__…`)와 화면이 그 번호를 가리키기 때문이다. 그 번호를 열린 자리(`/mcp`)로
 *    설치해 쓰는 앱 e2e · 앱 권한 e2e 와 함께 실행되면 서로 덮으므로, 이 파일은 Playwright 의 따로 선 프로젝트(`oauth`)로 다른 e2e 가 모두
 *    끝난 뒤에 실행된다(`playwright.config.ts`). 끝에 열린 자리로 되돌려 둔다.
 * ⚠ 테이프는 모델의 답만 대신하고 도구는 진짜로 실행된다(2026-11-11). 연결하지 않은 지켜지는 앱은 모델에 넘기지 않아(`app-turn.ts`) 화면이 서지 않으므로,
 *    지켜지는 자리는 먼저 「내 연결」에서 연결한 뒤 보낸다. 섞인 인증의 자리는 전송이 열려 연결 없이도 도구가 모델에 간다. 다만 읽기 범위만 받은
 *    연결이면 쓰는 도구(`add_card`)는 모델에 가지 않아 목록 화면 하나만 선다.
 * ⚠ 테스트들이 같은 앱 번호를 다른 자리로 다시 설치하므로 차례대로 실행된다.
 * ⚠ 화면 안에서는 연결하지 않는다. 이 세션은 「나」가 연 세션이라 화면이 「내 연결」로 가는 길을 세우고, 거기서 맺은 연결은 「나」의 대화에만 쓰인다.
 *    설치한 앱 카드의 조직 전체 연결과 비공개 팀의 연결은 따로다(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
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

/** 에이전트를 받는 이벤트 기록 앱(2026-11-06). 같은 지켜지는 자리를 다른 번호로 설치해 `sample-todo` 와 겹치지 않는다 */
const CASES = {
    id: "case-records",
    name: "이벤트 기록",
    server: { url: `${SAMPLE_APP_URL}/secure/mcp` },
    permissions: [],
    agents: { scope: "agents.write", manageUrl: `${SAMPLE_APP_URL}/secure/agents` },
};

const BLANK = {
    model: { id: "claude-opus-5-5" },
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }],
    mcp_servers: [],
    skills: [],
    hooks: [],
};

/** 섞인 인증의 자리(ChatGPT 의 securitySchemes). 토큰 없이도 열리고 도구마다 인증을 적는다 */
const MIXED = { ...OPEN, server: { url: `${SAMPLE_APP_URL}/mixed/mcp` } };

const widgets = (page: Page): Locator => appWidgets(page);

/** 화면의 문서. 다른 출처의 샌드박스 프록시(바깥 iframe) 안의 안쪽 iframe 이다(7b-1) */
const viewOf = (widget: Locator): FrameLocator => widget.locator("iframe").contentFrame().locator("iframe").contentFrame();

const stats = async (request: APIRequestContext): Promise<{ readonly authorized: Readonly<Record<string, number>>; readonly revoked: number; readonly agents: ReadonlyArray<{ readonly name: string; readonly owner: string; readonly permission: string }>; readonly agentDesk: { readonly tokens: number } }> =>
    (await request.get(`${SAMPLE_APP_URL}/oauth/test/stats`)).json();

/** 앱 화면이 띄우지 못한 자리의 길로 「내 연결」에 가서 연결한다. 시험용 인가 서버의 동의 화면에서 허용하면 콜백을 지나 「내 연결」로 돌아오고, 세션으로 돌아간다 */
const connectFromWidget = async (page: Page, label: "연결하기" | "다시 연결하기", widget = 0): Promise<void> =>
{
    const sessionPath = new URL(page.url()).pathname;

    await widgets(page).nth(widget).getByRole("button", { name: "커넥터 열기" }).click();
    await expect(page).toHaveURL(/\/customize\/connectors$/);
    await page.getByRole("list", { name: "앱 연결" }).locator('[data-app="sample-todo"]').getByRole("button", { name: `할 일 카드 ${label}`, exact: true }).click();
    await expect(page.getByRole("heading", { name: "할 일 카드에 연결할까요?" })).toBeVisible();
    await page.getByRole("button", { name: "허용" }).click();
    await expect(page).toHaveURL(/\/customize\/connectors\?app-connect=sample-todo%3Aconnected$/);
    await page.goto(sessionPath);
};

/** 「내 연결」에서 이 앱을 연결한다(모든 범위를 허락한다) */
const connectMine = async (page: Page): Promise<void> =>
{
    await page.goto("/customize/connectors");
    await page.getByRole("list", { name: "앱 연결" }).locator('[data-app="sample-todo"]').getByRole("button", { name: "할 일 카드 연결하기", exact: true }).click();
    await expect(page.getByRole("heading", { name: "할 일 카드에 연결할까요?" })).toBeVisible();
    await page.getByRole("button", { name: "허용" }).click();
    await expect(page).toHaveURL(/\/customize\/connectors\?app-connect=sample-todo%3Aconnected$/);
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

    test("OAuth 로 지켜지는 본보기 앱을 「내 연결」에서 시험용 인가 서버로 연결한 뒤 호출하면 테이프의 화면이 서고 화면의 도구가 토큰으로 호출되며, 철회되면 다시 연결하고, 조직 전체와 비공개 팀의 연결은 따로이고 비공개 프로젝트는 프로젝트 화면의 「앱」 탭에서 연결하며, 연결을 끊으면 다시 막힌다", async ({ page, request }) =>
    {
        expect((await request.post("/api/apps", { data: SECURE })).status()).toBe(201);
        await request.delete("/api/apps/sample-todo/oauth");
        await request.delete("/api/apps/sample-todo/oauth?holder=me");

        try
        {
            // 「내 연결」에서 인가 서버에 허용한 뒤 호출하면, 모델의 도구와 세션의 화면이 금고의 토큰으로 지켜지는 자리를 지난다
            await connectMine(page);
            await sendWithApp(page, PROMPT, "sample-todo");
            await idle(page);
            await expect(widgets(page)).toHaveCount(2);

            const boardView = viewOf(widgets(page).nth(0));

            await expect(boardView.getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();
            await expect(viewOf(widgets(page).nth(1)).getByRole("listitem").filter({ hasText: "우유 사기" })).toBeVisible();

            // 화면의 단추가 호출한 도구(쓰는 도구라 cards.write 가 있어야 한다)가 토큰을 싣고 지켜지는 자리를 지난다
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

            // 내 연결은 조직 전체 연결이 아니다. 설치한 앱의 카드는 조직 전체 연결이 없다고 보이고, 비공개 팀의 연결도 따로 맺어야 한다
            const sessionPath = new URL(page.url()).pathname;
            const card = page.getByRole("list", { name: "설치한 앱" }).locator('[data-app="sample-todo"]');

            await page.goto("/apps");
            await expect(card.locator('[data-slot="app-connection"]')).toContainText("조직 전체");
            await expect(card.locator('[data-slot="app-connection"]')).toContainText("연결 안 됨");

            const team = await (await request.post("/api/teams", { data: { name: `이벤트 기록 ${Date.now()}`, visibility: "private" } })).json() as { readonly id: string };

            await openTeamDetails(page, team.id, "설정");
            await expect(page.getByText("이 연결로 가져온 내용은 채널의 멤버 모두가 봐요.")).toBeVisible();
            await expect(page.getByRole("list", { name: "앱 연결" }).locator('[data-app="sample-todo"]')).toContainText("연결 안 됨");
            await page.screenshot({ path: test.info().outputPath("apps-oauth-team.png") });

            // 비공개 프로젝트의 오른쪽 「앱」 탭에서 그 프로젝트의 연결을 맺으면 인가 서버에 다녀와 탭이 다시 열리고 연결됨이 선다
            const project = await openProjectWithTeam(request, { name: `이벤트 ${Date.now()}`, visibility: "private" });
            const appsPanel = page.getByRole("region", { name: "앱", exact: true });
            const projectRow = appsPanel.getByRole("list", { name: "앱 연결" }).locator('[data-app="sample-todo"]');
            const appsTab = page.getByRole("toolbar", { name: "사이드 패널" }).getByRole("button", { name: "앱", exact: true });

            await page.goto(`/projects/${project.id}`);
            // ⚠ 화면이 깨어나기 전에 누르면 놓친다. 눌림이 설 때까지 다시 누른다
            await expect(async () =>
            {
                await appsTab.click();
                await expect(appsTab).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
            }).toPass();
            await expect(page).toHaveURL(new RegExp(`/projects/${project.id}\\?tab=apps$`));
            await expect(appsPanel).toContainText("이 연결로 가져온 내용은 프로젝트의 멤버 모두가 봐요.");
            // 에이전트마다 에이전트 정의에 적힌 앱과 그 연결 상태가 읽기 전용으로 선다
            await expect(appsPanel.getByRole("list", { name: "에이전트가 쓰는 앱" }).getByText("코디네이터", { exact: true })).toBeVisible();
            await expect(projectRow).toContainText("연결 안 됨");
            await projectRow.getByRole("button", { name: "할 일 카드 연결하기", exact: true }).click();
            await expect(page.getByRole("heading", { name: "할 일 카드에 연결할까요?" })).toBeVisible();
            await page.getByRole("button", { name: "허용" }).click();
            await expect(page).toHaveURL(new RegExp(`/projects/${project.id}\\?tab=apps&app-connect=sample-todo%3Aconnected$`));
            await expect(projectRow).toContainText("연결됨");
            await page.screenshot({ path: test.info().outputPath("apps-oauth-project.png") });
            await projectRow.getByRole("button", { name: "할 일 카드 연결 끊기" }).click();
            await expect(projectRow).toContainText("연결 안 됨");

            // 「내 연결」에서 연결을 끊으면 인가 서버에 철회를 알리고, 세션의 화면은 다시 막힌다
            const revokedBefore = (await stats(request)).revoked;
            const mine = page.getByRole("list", { name: "앱 연결" }).locator('[data-app="sample-todo"]');

            await page.goto("/customize/connectors");
            // ⚠ 서버가 읽어 흘린 목록은 자리를 바꾸기 전까지 숨은 채로도 문서에 있어, 보이는 것으로 좁힌다
            await expect(page.getByText("내 연결은 나와 에이전트의 대화에서만 써요. 채널에서는 쓰지 않아요.").locator("visible=true")).toBeVisible();
            await expect(mine.locator('[data-slot="app-connection"]')).toContainText("연결됨");
            await page.screenshot({ path: test.info().outputPath("apps-oauth-mine.png") });
            await mine.getByRole("button", { name: "할 일 카드 연결 끊기" }).click();
            await expect(mine.locator('[data-slot="app-connection"]')).toContainText("연결 안 됨");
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

    test("섞인 인증의 앱은 연결 없이 화면이 서고, oauth2 도구와 도전(mcp/www_authenticate)을 실은 도구는 그 화면 아래에 연결을 맺는 길을 세우며, 「내 연결」에서 맺으면 그 도구가 토큰으로 호출되고 연결한 계정의 이름이 선다", async ({ page, request }) =>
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
            await boardView.getByRole("button", { name: "대화 읽기" }).click();
            await expect(boardView.getByRole("status")).toHaveText("대화를 읽지 못했어요.");
            await expect(connect).toContainText("연결 안 됨");
            await expect(connect.getByRole("button", { name: "커넥터 열기" })).toBeVisible();

            // oauth2 만 적은 도구(끝내기)는 연결하지 않았으면 앱 서버에 보내지 않는다
            const before = (await stats(request)).authorized.complete_card ?? 0;

            await boardView.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }).click();
            await expect(boardView.getByRole("status")).toHaveText("카드를 끝내지 못했어요.");
            expect((await stats(request)).authorized.complete_card ?? 0).toBe(before);
            await page.screenshot({ path: test.info().outputPath("apps-mixed-connect.png") });

            // 「내 연결」에서 맺으면 같은 도구가 토큰을 싣고 호출된다
            await connectFromWidget(page, "연결하기", 1);

            const again = viewOf(widgets(page).nth(1));

            await again.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }).click();
            await expect(again.getByRole("status")).toHaveText("「우유 사기」 카드를 끝냈어요.");
            expect((await stats(request)).authorized.complete_card ?? 0).toBe(before + 1);

            // 연결한 계정의 이름(openai/profile)이 「내 연결」에 선다
            const mine = page.getByRole("list", { name: "앱 연결" }).locator('[data-app="sample-todo"]');

            await page.goto("/customize/connectors");
            await expect(mine.locator('[data-slot="app-connection"]')).toContainText("연결됨");
            await expect(mine.locator('[data-slot="app-connection"]')).toContainText("시험 사용자 계정");
            await page.screenshot({ path: test.info().outputPath("apps-mixed-mine.png") });
        }
        finally
        {
            await request.delete("/api/apps/sample-todo/oauth");
            await request.delete("/api/apps/sample-todo/oauth?holder=me");
            await request.post("/api/apps", { data: OPEN });
        }
    });

    test("조직 소유자가 「내 연결」에서 등록 권한을 주고 배포를 앱에 에이전트로 등록하면 앱에는 권한 없는 에이전트로 서고, 앱의 화면에서 권한을 주면 「권한 확인」이 우리 키로 서명해 받은 토큰의 범위로 보이며, 등록을 거두면 앱에서도 빠진다", async ({ page, request }) =>
    {
        const stamp = Date.now();
        const name = `코디네이터 ${stamp}`;

        expect((await request.post("/api/apps", { data: CASES })).status()).toBe(201);
        await request.delete("/api/apps/case-records/oauth?holder=me");

        const created = await request.post("/api/agents", { data: { name, ...BLANK } });

        expect(created.status()).toBe(201);

        const agent = (await created.json()) as { readonly id: string };
        const hired = await request.post(`/api/agents/${agent.id}/instances`, { data: { name } });

        expect(hired.status()).toBe(201);

        const deployment = (await hired.json()) as { readonly id: string };
        const row = page.getByRole("list", { name: "앱 연결" }).locator('[data-app="case-records"]');
        const mine = row.locator(`[data-deployment="${deployment.id}"]`);
        const said = row.locator('[data-slot="agent-accounts"]').getByRole("status");

        try
        {
            // 연결하지 않았으면 등록 권한이 없다고 알리고 등록하기는 막혀 있다
            await page.goto("/customize/connectors");
            await expect(row.getByRole("region", { name: "이벤트 기록의 에이전트" })).toContainText("등록 권한이 있어야 해요");
            await expect(mine).toContainText("등록 안 함");
            await expect(mine.getByRole("button", { name: `${name} 등록하기` })).toBeDisabled();

            // 「등록 권한 주기」는 내 연결을 맺으며 등록 범위를 함께 청한다. 앱의 동의 화면이 에이전트를 들일 수 있다고 알린다
            await row.getByRole("button", { name: "등록 권한 주기" }).click();
            await expect(page.getByText("이 공간에 에이전트를 들일 수도 있어요.")).toBeVisible();
            await page.getByRole("button", { name: "허용" }).click();
            await expect(page).toHaveURL(/\/customize\/connectors\?app-connect=case-records%3Aconnected$/);

            // 등록하면 앱에는 「나」가 들인 권한 없는 에이전트로 선다
            await mine.getByRole("button", { name: `${name} 등록하기` }).click();
            await expect(said).toHaveText("등록했어요. 앱에서 이 에이전트의 권한을 정해 주세요.");
            await expect(mine).toContainText("등록함");
            expect((await stats(request)).agents).toContainEqual(expect.objectContaining({ name, owner: "user-1", permission: "none" }));

            // 「권한 확인」은 우리 키로 서명한 증서로 토큰을 받는다. 앱은 창의 공개 키로 서명을 확인하고, 아직 준 권한이 없다
            const tokensBefore = (await stats(request)).agentDesk.tokens;

            await mine.getByRole("button", { name: `${name} 권한 확인` }).click();
            await expect(said).toHaveText(`${name}: 앱에서 아직 권한을 받지 않았어요`);
            expect((await stats(request)).agentDesk.tokens).toBe(tokensBefore + 1);

            // 앱의 화면에서 권한을 주고 돌아와 확인하면 그 범위가 선다
            await expect(row.getByRole("link", { name: "앱에서 권한 정하기" })).toHaveAttribute("href", `${SAMPLE_APP_URL}/secure/agents`);
            await page.goto(`${SAMPLE_APP_URL}/secure/agents`);
            await page.getByRole("combobox", { name: `${name}의 권한` }).selectOption("read");
            await page.getByRole("row").filter({ hasText: name }).getByRole("button", { name: "저장" }).click();
            await expect(page.getByRole("combobox", { name: `${name}의 권한` })).toHaveValue("read");
            await page.screenshot({ path: test.info().outputPath("apps-agent-permissions.png") });
            await page.goto("/customize/connectors");
            await mine.getByRole("button", { name: `${name} 권한 확인` }).click();
            await expect(said).toHaveText(`${name}: 앱이 준 권한: cards.read`);
            await page.reload();
            await expect(mine).toContainText("앱이 준 권한: cards.read");
            await mine.scrollIntoViewIfNeeded();
            await page.screenshot({ path: test.info().outputPath("apps-agent-accounts.png") });

            // 등록을 거두면 앱에서도 빠진다
            await mine.getByRole("button", { name: `${name} 등록 해제` }).click();
            await expect(mine).toContainText("등록 안 함");
            expect((await stats(request)).agents.map((each) => each.name)).not.toContain(name);
        }
        finally
        {
            await request.delete(`/api/apps/case-records/agents?deployment=${deployment.id}`);
            await request.post(`/api/deployments/${deployment.id}/archive`);
            await request.delete("/api/apps/case-records");
        }
    });

    test("범위가 모자란 연결은 그 도구만 막히고 같은 연결의 다른 도구는 그대로 호출되며, 「권한 더 받기」로 범위를 받으면 막힌 도구가 다시 호출된다", async ({ page, request }) =>
    {
        expect((await request.post("/api/apps", { data: MIXED })).status()).toBe(201);
        await request.delete("/api/apps/sample-todo/oauth");
        await request.delete("/api/apps/sample-todo/oauth?holder=me");

        const mine = page.getByRole("list", { name: "앱 연결" }).locator('[data-app="sample-todo"]');

        try
        {
            // 「내 연결」에서 보기만 허락해 cards.read 만 받는다
            await page.goto("/customize/connectors");
            await mine.getByRole("button", { name: "할 일 카드 연결하기", exact: true }).click();
            await expect(page.getByRole("heading", { name: "할 일 카드에 연결할까요?" })).toBeVisible();
            await page.getByRole("button", { name: "보기만 허락" }).click();
            await expect(page).toHaveURL(/\/customize\/connectors\?app-connect=sample-todo%3Aconnected$/);
            await expect(mine.locator('[data-slot="app-connection"]')).toContainText("연결됨");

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
            await boardView.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }).click();
            await expect(boardView.getByRole("status")).toHaveText("카드를 끝내지 못했어요.");
            expect((await stats(request)).authorized.complete_card ?? 0).toBe(before);
            await expect(connect).toContainText("연결됨");
            await expect(connect).toContainText("권한이 더 있어야 쓸 수 있는 기능이 있어요.");

            // 같은 연결의 다른 도구(대화 읽기)는 그대로 토큰으로 호출된다
            await boardView.getByRole("button", { name: "대화 읽기" }).click();
            await expect(boardView.getByRole("status")).toContainText("대화에서 메시지");
            await page.screenshot({ path: test.info().outputPath("apps-scope-blocked.png") });

            // 「권한 더 받기」는 맺는 자리로 가고, 그 자리의 단추가 받은 범위와 모자란 범위를 합쳐 다시 인가한다
            const sessionPath = new URL(page.url()).pathname;

            await connect.getByRole("button", { name: "권한 더 받기" }).click();
            await expect(page).toHaveURL(/\/customize\/connectors$/);
            await expect(mine.locator('[data-slot="app-connection"]')).toContainText("권한이 더 있어야 쓸 수 있는 기능이 있어요.");
            await mine.getByRole("button", { name: "할 일 카드 권한 더 받기", exact: true }).click();
            await expect(page.getByText("카드를 보고 만들 수 있게 돼요.", { exact: false })).toBeVisible();
            await page.getByRole("button", { name: "허용", exact: true }).click();
            await expect(page).toHaveURL(/\/customize\/connectors\?app-connect=sample-todo%3Aconnected$/);
            await expect(mine.getByRole("button", { name: "할 일 카드 권한 더 받기", exact: true })).toHaveCount(0);

            // 범위를 받았으니 막혔던 도구가 다시 호출된다
            await page.goto(sessionPath);

            const again = viewOf(widgets(page).last());

            await again.getByRole("listitem").filter({ hasText: "우유 사기" }).getByRole("button", { name: "끝내기" }).click();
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
