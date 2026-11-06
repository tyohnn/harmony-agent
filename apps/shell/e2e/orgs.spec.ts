import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

import { ME, NEIGHBOR, NEIGHBORHOOD, PLAYGROUND, SEED_PASSWORD } from "./auth";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 조직 레일과 로그인(12단계). 완료 조건: 두 조직을 오가도 서로의 팀 · 채널 · 배포 · 세션 · 드라이브 · 앱이 보이지 않는다.
 *
 * 「나」는 Playground 와 이웃 조직의 구성원이고, 「이웃」은 이웃 조직만의 구성원이다(커널의 `auth/seed.ts`).
 *
 * ⚠ 조직 쿠키는 그 브라우저 문맥에만 있다. 조직을 바꾸는 테스트는 제 문맥을 새로 열어 다른 테스트의 조직을 바꾸지 않는다.
 */
const BLANK = {
    description: null,
    model: { id: "claude-opus-5-5", speed: "standard" },
    system: null,
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }],
    mcp_servers: [],
    skills: [],
    hooks: [],
};

const json = async <T>(response: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await response).json()) as T;

/** 새 브라우저 문맥에 그 계정으로 들어간다. 그 문맥의 페이지를 돌려준다 */
const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};

const ids = async (request: APIRequestContext, url: string): Promise<ReadonlyArray<string>> => (await json<ReadonlyArray<{ id: string }>>(request.get(url))).map((row) => row.id);

const rail = (page: Page) => page.getByRole("navigation", { name: "조직" });

test.describe("로그인", () =>
{
    test.use({ storageState: { cookies: [], origins: [] } });

    test("세션 없이 열면 로그인으로 가고 창구는 401 이며, 시드 계정으로 들어가면 가려던 화면으로 돌아온다", async ({ page }) =>
    {
        await page.goto("/teams");

        await expect(page).toHaveURL(/\/login\?next=%2Fteams$/);
        expect((await page.request.get("/api/teams")).status()).toBe(401);

        await page.getByRole("button", { name: `${ME.name} 님으로 들어가기` }).click();

        await expect(page).toHaveURL(/\/teams$/);
        await expect(rail(page).getByRole("link", { name: new RegExp(`^${PLAYGROUND.name}`) })).toHaveAttribute("aria-current", "true");
    });

    test("비밀번호가 틀리면 들이지 않고 까닭을 보인다", async ({ page }) =>
    {
        await page.goto("/login");
        await page.getByLabel("이메일").fill(ME.email);
        await page.getByLabel("비밀번호").fill("wrong-password");
        await page.getByRole("button", { name: "로그인", exact: true }).click();

        await expect(page.getByRole("alert").filter({ hasText: "이메일이나 비밀번호가 맞지 않아요" })).toBeVisible();
        await expect(page).toHaveURL(/\/login$/);
    });
});

test.describe("두 조직", () =>
{
    test("두 조직을 오가도 서로의 팀 · 채널 · 배포 · 세션 · 드라이브 · 앱이 보이지 않는다", async ({ browser }) =>
    {
        // ⚠ 만드는 것은 이웃 조직에 둔다. 다른 e2e 가 도는 Playground 의 목록이 실행마다 길어지지 않게 한다
        const page = await signedIn(browser, ME.email);
        const stamp = Date.now();
        const request = page.request;

        await page.goto("/sessions");
        await rail(page).getByRole("button", { name: NEIGHBORHOOD.name }).click();
        await expect(rail(page).getByRole("link", { name: new RegExp(`^${NEIGHBORHOOD.name}`) })).toHaveAttribute("aria-current", "true");

        const team = await json<{ id: string }>(request.post("/api/teams", { data: { name: `이웃 팀 ${stamp}` } }));
        const agent = await json<{ id: string }>(request.post("/api/agents", { data: { name: `이웃 비서 ${stamp}`, ...BLANK } }));
        const deployment = await json<{ id: string }>(request.post(`/api/agents/${agent.id}/instances`, { data: { name: `이웃 비서 ${stamp}` } }));
        const session = await json<{ id: string }>(request.post("/api/sessions", { data: { text: `이웃의 세션 ${stamp}` } }));
        const appId = `org-app-${stamp}`;

        expect((await request.post("/api/apps", { data: { id: appId, name: `이웃의 앱 ${stamp}`, server: { url: `${SAMPLE_APP_URL}/mcp` }, permissions: [] } })).status()).toBe(201);

        // 이웃 조직에서는 모두 보인다(사이드바의 「팀」은 맨 위 겹에 선다)
        await page.goto("/sessions");
        await expect(page.getByRole("list", { name: "팀", exact: true })).toContainText(`이웃 팀 ${stamp}`);
        expect(await ids(request, "/api/teams")).toContain(team.id);
        expect(await ids(request, "/api/apps")).toContain(appId);

        // Playground 로 바꾸면 이웃 조직의 것이 목록에서 빠지고 상세는 없는 것이다
        await rail(page).getByRole("button", { name: PLAYGROUND.name }).click();

        await expect(page).toHaveURL(/\/sessions$/);
        await expect(rail(page).getByRole("link", { name: new RegExp(`^${PLAYGROUND.name}`) })).toHaveAttribute("aria-current", "true");
        await expect(page.getByRole("list", { name: "팀", exact: true })).not.toContainText(`이웃 팀 ${stamp}`);
        expect(await ids(request, "/api/teams")).not.toContain(team.id);
        expect((await request.get(`/api/teams/${team.id}`)).status()).toBe(404);
        expect((await request.get(`/api/channels/team/${team.id}`)).status()).toBe(404);
        expect(await ids(request, "/api/instances")).not.toContain(deployment.id);
        expect((await request.get(`/api/deployments/${deployment.id}/runs`)).status()).toBe(404);
        expect(await ids(request, "/api/sessions")).not.toContain(session.id);
        expect((await request.get(`/api/sessions/${session.id}`)).status()).toBe(404);
        expect((await request.get(`/api/drive?space=team:${team.id}`)).status()).toBe(404);
        expect(await ids(request, "/api/apps")).not.toContain(appId);
        expect((await request.get(`/api/apps/${appId}`)).status()).toBe(404);

        await page.goto(`/teams/${team.id}`);
        await expect(page.getByText("팀이 없어요")).toBeVisible();
        await page.goto("/sessions");

        // 다시 이웃 조직으로 오면 그대로 있다
        await rail(page).getByRole("button", { name: NEIGHBORHOOD.name }).click();

        await expect(rail(page).getByRole("link", { name: new RegExp(`^${NEIGHBORHOOD.name}`) })).toHaveAttribute("aria-current", "true");
        expect(await ids(request, "/api/teams")).toContain(team.id);
        expect((await request.get(`/api/sessions/${session.id}`)).status()).toBe(200);

        await request.delete(`/api/apps/${appId}`);
        await page.context().close();
    });

    test("이웃 조직만의 사람은 Playground 의 팀을 목록에서 보지 못하고 상세는 404 이며, 구성원이 아닌 조직으로 바꾸면 거절한다", async ({ browser, request }) =>
    {
        const team = await json<{ id: string }>(request.post("/api/teams", { data: { name: `나만의 팀 ${Date.now()}` } }));
        const page = await signedIn(browser, NEIGHBOR.email);

        expect(await ids(page.request, "/api/teams")).not.toContain(team.id);
        expect((await page.request.get(`/api/teams/${team.id}`)).status()).toBe(404);
        expect((await page.request.put("/api/me/org", { data: { tenantId: PLAYGROUND.id } })).status()).toBe(403);

        await page.goto("/sessions");
        await expect(rail(page).getByRole("link", { name: new RegExp(`^${NEIGHBORHOOD.name}`) })).toHaveAttribute("aria-current", "true");
        await expect(rail(page).getByRole("button", { name: PLAYGROUND.name })).toHaveCount(0);

        await page.context().close();
    });
});
