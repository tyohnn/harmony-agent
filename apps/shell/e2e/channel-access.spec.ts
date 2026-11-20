import { expect, test, type Browser, type Page } from "@playwright/test";

import { COLLEAGUE, SEED_PASSWORD } from "./auth";
import { approveIn, README } from "./helpers";

/**
 * 조직 안의 채널 접근(12b). 같은 조직의 두 사람, 「나」(소유자)와 「동료」(구성원)로 잰다.
 *
 * - 비공개 프로젝트(그 채널 · 세션)는 동료의 목록에 없고 상세는 404 다.
 * - 공개 프로젝트는 동료가 보지만 보기만 한다. 말을 남기면 403 · `view-only` 다(2026-11-18).
 * - 나가 시작한 턴의 승인 카드는 동료에게 단추 없이 선다.
 *
 * ⚠ 「나」는 소유자라 비공개 프로젝트를 본다(12b 가 바꾸지 않은 규칙). 그래서 보지 못하는 쪽은 늘 동료로 잰다.
 * ⚠ 팀 채널과 「참여하기」는 팀과 함께 걷었다(2026-11-20).
 * ⚠ 동료는 제 브라우저 문맥으로 들어간다. 다른 테스트가 쓰는 「나」의 상태를 바꾸지 않는다.
 */
const BLANK = {
    model: { id: "claude-opus-5-5" },
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true } }],
    hooks: [],
};

const json = async <T>(response: Promise<{ json: () => Promise<unknown> }>): Promise<T> => (await (await response).json()) as T;

/** 새 브라우저 문맥에 그 계정으로 들어간다 */
const signedIn = async (browser: Browser, email: string): Promise<Page> =>
{
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();

    expect((await page.request.post("/api/auth/login", { data: { email, password: SEED_PASSWORD } })).status()).toBe(200);

    return page;
};

const ids = async (page: Page, url: string): Promise<ReadonlyArray<string>> => (await json<ReadonlyArray<{ id: string }>>(page.request.get(url))).map((row) => row.id);

test.describe("조직 안의 채널 접근", () =>
{
    test("같은 조직의 동료에게 비공개 프로젝트 · 그 세션은 보이지 않고, 공개 프로젝트는 보기만 하며, 남이 시작한 턴의 승인 단추가 없다", async ({ page, browser }) =>
    {
        const stamp = Date.now();
        const request = page.request;
        const agent = await json<{ id: string }>(request.post("/api/agents", { data: { name: `리서처 ${stamp}`, ...BLANK } }));
        const deployment = await json<{ id: string }>(request.post(`/api/agents/${agent.id}/instances`, { data: { name: `리서처 ${stamp}` } }));
        // ⚠ 나만 보는 대화는 내가 연 비공개 프로젝트 안의 세션이다(공개 프로젝트는 다른 조직원이 보기만 한다)
        const mine = await json<{ id: string }>(request.post("/api/projects", { data: { name: `내 프로젝트 ${stamp}`, visibility: "private" } }));
        const open = await json<{ id: string }>(request.post("/api/projects", { data: { name: `공개 ${stamp}`, visibility: "public" } }));

        for (const project of [mine.id, open.id])
        {
            expect((await request.post(`/api/projects/${project}/invitees`, { data: { invitee: { type: "instance", instanceId: deployment.id } } })).status()).toBe(201);
        }

        const dm = await json<{ id: string }>(request.post("/api/sessions", { data: { text: `나만 보는 말 ${stamp}`, instanceId: deployment.id, projectId: mine.id } }));

        // 나가 공개 프로젝트에서 연 턴은 승인을 기다린다
        const posted = await json<{ id: string; sessionId: string }>(request.post(`/api/channels/project/${open.id}`, { data: { text: `@리서처 ${stamp} ${README}`, options: { mode: "default" } } }));

        const colleague = await signedIn(browser, COLLEAGUE.email);

        // 비공개 프로젝트 · 그 세션은 목록에 없고 상세는 404 다
        expect(await ids(colleague, "/api/projects")).not.toContain(mine.id);
        expect((await colleague.request.get(`/api/channels/project/${mine.id}`)).status()).toBe(404);
        expect(await ids(colleague, "/api/sessions")).not.toContain(dm.id);
        expect((await colleague.request.get(`/api/sessions/${dm.id}`)).status()).toBe(404);

        await colleague.goto(`/sessions/${dm.id}`);
        await expect(colleague.getByText("세션을 찾을 수 없어요", { exact: false })).toBeVisible();

        // 공개 프로젝트는 보지만 말을 남기지 못한다
        expect(await ids(colleague, "/api/projects")).toContain(open.id);

        const refused = await colleague.request.post(`/api/channels/project/${open.id}`, { data: { text: "끼어들기" } });

        expect(refused.status()).toBe(403);
        expect(await refused.json()).toMatchObject({ reason: "view-only" });

        // 나가 시작한 턴의 승인 카드는 동료에게 단추 없이 선다
        await colleague.goto(`/sessions/${posted.sessionId}`);

        const card = colleague.locator('[data-slot="approval"]');

        await expect(card).toBeVisible();
        await expect(card.getByRole("button", { name: "허용", exact: true })).toHaveCount(0);

        // 시작한 사람이 승인하면 턴이 이어진다. 서버가 막는 것은 커널 테스트(approvals.test.ts)가 잰다
        await page.goto(`/sessions/${posted.sessionId}`);
        await approveIn(page.locator("main"));
        await expect(page.locator('[data-slot="markdown"]').last()).toBeVisible({ timeout: 15_000 });

        await colleague.context().close();
    });
});
