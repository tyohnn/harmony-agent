import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

import { ME, NEIGHBOR, NEIGHBORHOOD, PLAYGROUND, SEED_PASSWORD } from "./auth";
import { BLANK, expectCurrentOrg, openOrgMenu, switchOrg } from "./helpers";
import { SAMPLE_APP_URL } from "./ports";

/**
 * 조직 선택와 로그인(12단계). 완료 조건: 두 조직을 오가도 서로의 팀 · 채널 · 고용한 에이전트 · 세션 · 드라이브 · 앱이 보이지 않는다.
 *
 * 「나」는 Playground 와 이웃 조직의 구성원이고, 「이웃」은 이웃 조직만의 구성원이다(커널의 `auth/seed.ts`).
 *
 * ⚠ 조직 쿠키는 그 브라우저 문맥에만 있다. 조직을 바꾸는 테스트는 제 문맥을 새로 열어 다른 테스트의 조직을 바꾸지 않는다.
 */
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

test.describe("로그인", () =>
{
    test.use({ storageState: { cookies: [], origins: [] } });

    test("세션 없이 열면 로그인으로 가고 창구는 401 이며, 시드 계정으로 들어가면 가려던 화면으로 돌아온다", async ({ page }) =>
    {
        await page.goto("/members");

        await expect(page).toHaveURL(/\/login\?next=%2Fmembers$/);
        expect((await page.request.get("/api/teams")).status()).toBe(401);

        await page.getByRole("button", { name: `${ME.name} 님으로 들어가기` }).click();

        await expect(page).toHaveURL(/\/members$/);
        await expectCurrentOrg(page, PLAYGROUND.name);
    });

    test("비밀번호가 틀리면 들이지 않고 이유를 보인다", async ({ page }) =>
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
    test("두 조직을 오가도 서로의 팀 · 채널 · 고용한 에이전트 · 세션 · 드라이브 · 앱이 보이지 않는다", async ({ browser }) =>
    {
        // ⚠ 만드는 것은 이웃 조직에 둔다. 다른 e2e 가 실행되는 Playground 의 목록이 실행마다 길어지지 않게 한다
        const page = await signedIn(browser, ME.email);
        const stamp = Date.now();
        const request = page.request;

        await page.goto("/projects");
        await switchOrg(page, NEIGHBORHOOD.name);
        await expectCurrentOrg(page, NEIGHBORHOOD.name);

        const team = await json<{ id: string }>(request.post("/api/teams", { data: { name: `이웃 팀 ${stamp}` } }));
        const agent = await json<{ id: string }>(request.post("/api/agents", { data: { name: `이웃 비서 ${stamp}`, ...BLANK } }));
        const deployment = await json<{ id: string }>(request.post(`/api/agents/${agent.id}/instances`, { data: { name: `이웃 비서 ${stamp}` } }));
        const project = await json<{ id: string }>(request.post("/api/projects", { data: { name: `이웃 프로젝트 ${stamp}` } }));

        // 프로젝트 안의 세션은 그 프로젝트에 더한 에이전트로만 연다(2026-11-20)
        expect((await request.post(`/api/projects/${project.id}/invitees`, { data: { invitee: { type: "instance", instanceId: deployment.id } } })).status()).toBe(201);
        const session = await json<{ id: string }>(request.post("/api/sessions", { data: { text: `이웃의 세션 ${stamp}`, instanceId: deployment.id, projectId: project.id } }));

        // 고용한 에이전트 없이 · 프로젝트 없이 여는 세션은 없다(2026-11-08 · 2026-11-17)
        expect((await request.post("/api/sessions", { data: { text: `고용한 에이전트 없는 세션 ${stamp}` } })).status()).toBe(400);
        expect((await request.post("/api/sessions", { data: { text: `프로젝트 없는 세션 ${stamp}`, instanceId: deployment.id } })).status()).toBe(400);
        const appId = `org-app-${stamp}`;

        expect((await request.post("/api/apps", { data: { id: appId, name: `이웃의 앱 ${stamp}`, server: { url: `${SAMPLE_APP_URL}/mcp` }, permissions: [] } })).status()).toBe(201);

        // 이웃 조직에서는 모두 보인다
        await page.goto("/projects");
        expect(await ids(request, "/api/teams")).toContain(team.id);
        expect(await ids(request, "/api/apps")).toContain(appId);

        // Playground 로 바꾸면 이웃 조직의 것이 목록에서 빠지고 상세는 없는 것이다
        await switchOrg(page, PLAYGROUND.name);

        // ⚠ 조직을 바꾸면 「홈」으로 가고, 「홈」은 그 조직의 마지막 프로젝트(없으면 프로젝트 목록)다(2026-11-17)
        await expect(page).toHaveURL(/\/projects(\/[0-9a-f-]{36})?$/);
        await expectCurrentOrg(page, PLAYGROUND.name);
        expect(await ids(request, "/api/teams")).not.toContain(team.id);
        expect((await request.get(`/api/teams/${team.id}`)).status()).toBe(404);
        expect((await request.get(`/api/channels/team/${team.id}`)).status()).toBe(404);
        expect(await ids(request, "/api/instances")).not.toContain(deployment.id);
        expect((await request.get(`/api/deployments/${deployment.id}/computer`)).status()).toBe(404);
        expect(await ids(request, "/api/sessions")).not.toContain(session.id);
        expect((await request.get(`/api/sessions/${session.id}`)).status()).toBe(404);
        expect((await request.get(`/api/drive?space=team:${team.id}`)).status()).toBe(404);
        expect(await ids(request, "/api/apps")).not.toContain(appId);
        expect((await request.get(`/api/apps/${appId}`)).status()).toBe(404);

        await page.goto(`/teams/${team.id}`);
        await expect(page.getByText("팀이 없어요")).toBeVisible();
        await page.goto("/projects");

        // 다시 이웃 조직으로 오면 그대로 있다
        await switchOrg(page, NEIGHBORHOOD.name);

        await expectCurrentOrg(page, NEIGHBORHOOD.name);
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

        await page.goto("/projects");
        await expectCurrentOrg(page, NEIGHBORHOOD.name);
        await openOrgMenu(page);
        await expect(page.getByRole("menuitem", { name: PLAYGROUND.name, exact: true })).toHaveCount(0);

        await page.context().close();
    });
});
